import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { ObjectId } from 'mongodb';

test('auth, catalog, ownership and booking invariants', async () => {
  const memory = await MongoMemoryServer.create();
  process.env.MONGODB_URI = memory.getUri();
  process.env.MONGODB_DATABASE = 'caternest_test';
  process.env.CLIENT_ORIGIN = 'http://localhost:3000';
  process.env.BETTER_AUTH_URL = 'http://localhost:47001';
  process.env.AUTH_JWKS_URL = 'http://localhost:47001/api/auth/jwks';
  process.env.PUBLIC_API_URL = 'https://example.com/';
  process.env.PAYMENT_GATEWAY = 'shurjopay';
  process.env.SHURJOPAY_BASE_URL = 'https://sandbox.shurjopayment.com';
  process.env.SHURJOPAY_USERNAME = 'sandbox-id';
  process.env.SHURJOPAY_PASSWORD = 'sandbox-password';
  process.env.SHURJOPAY_PREFIX = 'NOK';
  process.env.GEMINI_API_KEY = 'test-key-not-a-real-secret';
  let assistantSystemPrompt='';
  const realFetch = globalThis.fetch;
  let gatewayCalls=0; let transactionId=''; let gatewayOrderId=''; let validAmount='40000.00'; let currency='BDT'; let providerCode='1000'; let bankStatus='Success'; let transactionStatus='Success'; let callbackUrl='';
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if(url.includes('generativelanguage.googleapis.com/')){assistantSystemPrompt=JSON.parse(options.body).systemInstruction.parts[0].text;return Response.json({candidates:[{content:{parts:[{text:'Confirmed bookings may use sandbox checkout; no real money is transferred.'}]}}]});}
    if(url==='https://sandbox.shurjopayment.com/api/get_token')return Response.json({token:'demo-token',store_id:1});
    if(url==='https://sandbox.shurjopayment.com/api/secret-pay') { gatewayCalls++;const data=JSON.parse(options.body); transactionId=data.order_id;gatewayOrderId=`NOKTEST${gatewayCalls}`;callbackUrl=data.return_url;return Response.json({checkout_url:'https://sandbox.securepay.shurjopayment.com/spaycheckout/?demo=1',sp_order_id:gatewayOrderId,customer_order_id:transactionId,amount:40000,currency:'BDT'}); }
    if(url==='https://sandbox.shurjopayment.com/api/verification')return Response.json([{order_id:gatewayOrderId,customer_order_id:transactionId,amount:validAmount,currency,sp_code:providerCode,bank_status:bankStatus,transaction_status:transactionStatus}]);
    return realFetch(input,options);
  };
  process.env.BETTER_AUTH_SECRET = 'test-secret-not-for-production-123456789';
  const { db, mongo, connectDatabase } = await import('../dist/db.js');
  const { app } = await import('../dist/app.js');
  await connectDatabase();
  const server = app.listen(47001);
  const api = request(server);
  try {
    const signup = async (email, role) => api.post('/api/auth/sign-up/email').set('Origin','http://localhost:3000').send({name:'Test user',email,password:'strongpassword123',role});
    const manager=await signup('manager@example.com','admin');
    assert.equal(manager.status,200,JSON.stringify(manager.body));
    const managerId=manager.body.user.id;
    let user=await db.collection('user').findOne({_id:new ObjectId(managerId)});
    assert.equal(user.role,'customer','signup must not allow role elevation');
    await db.collection('user').updateOne({_id:new ObjectId(managerId)},{$set:{role:'manager'}});
    const tokenResponse=await api.get('/api/auth/token').set('Cookie',manager.headers['set-cookie']);
    assert.equal(tokenResponse.status,200,JSON.stringify(tokenResponse.body));
    const managerToken=tokenResponse.body.token;
    const customer=await signup('customer@example.com','admin');
    assert.equal(customer.status,200,JSON.stringify(customer.body));
    const customerToken=(await api.get('/api/auth/token').set('Cookie',customer.headers['set-cookie'])).body.token;
    const admin=await signup('admin@example.com','admin');
    await db.collection('user').updateOne({_id:new ObjectId(admin.body.user.id)},{$set:{role:'admin'}});
    const adminToken=(await api.get('/api/auth/token').set('Cookie',admin.headers['set-cookie'])).body.token;
    const assistant=await api.post('/api/assistant').send({message:'When can I pay?',history:[]});assert.equal(assistant.status,200);assert.match(assistantSystemPrompt,/Once confirmed/);assert.match(assistantSystemPrompt,/no real money is transferred/);assert.doesNotMatch(assistantSystemPrompt,/paid only after the event is completed/);
    const msg={name:'Test Person',email:'test@example.com',phone:'',subject:'Feedback',message:'This is a test message.'};
    assert.equal((await api.post('/api/contact').send({...msg,email:'bad'})).status,400);
    assert.equal((await api.post('/api/contact').send({...msg,website:'spam'})).status,202);
    assert.equal(await db.collection('messages').countDocuments(),0,'honeypot must not store a message');
    assert.equal((await api.post('/api/contact').send(msg)).status,201);
    assert.equal((await api.get('/api/dashboard/admin/messages').set('Authorization',`Bearer ${customerToken}`)).status,403);
    const inbox=await api.get('/api/dashboard/admin/messages').set('Authorization',`Bearer ${adminToken}`);assert.equal(inbox.status,200);assert.equal(inbox.body.data[0].message,msg.message);
    await api.post('/api/contact').send(msg);await api.post('/api/contact').send(msg);
    assert.equal((await api.post('/api/contact').send(msg)).status,429,'shared IP limit must apply');

    const occasion=await api.post('/api/categories').set('Authorization',`Bearer ${adminToken}`).send({name:'Office test',shortNote:'Team meals',details:'Plan a meeting.',highlights:['Menu options'],faqs:[{question:'How?',answer:'Explore packages.'}]});
    assert.equal(occasion.status,201,JSON.stringify(occasion.body));
    const edited=await api.patch(`/api/categories/${occasion.body.data._id}`).set('Authorization',`Bearer ${adminToken}`).send({details:'Updated details',highlights:['Updated highlight']});
    assert.equal(edited.status,200,JSON.stringify(edited.body));assert.equal(edited.body.data.details,'Updated details');assert.deepEqual(edited.body.data.highlights,['Updated highlight']);assert.equal(edited.body.data.faqs[0].question,'How?');
    const denied=await api.patch(`/api/categories/${occasion.body.data._id}`).set('Authorization',`Bearer ${customerToken}`).send({details:'Not permitted'});assert.equal(denied.status,403);
    const category=await db.collection('categories').insertOne({name:'Birthday',deleted:false});
    const pkg=await api.post('/api/packages').set('Authorization',`Bearer ${managerToken}`).send({name:'Celebration Feast',description:'A carefully prepared birthday meal.',categoryId:String(category.insertedId),pricePerPerson:500,minGuests:20,images:[],menuItems:[{name:'Rice',description:'Steamed rice',category:'Main'}]});
    assert.equal(pkg.status,201,JSON.stringify(pkg.body));
    await db.collection('packages').updateOne({_id:new ObjectId(pkg.body.data._id)},{$set:{imageIllustrative:true}});
    const samePhoto=await api.patch(`/api/packages/${pkg.body.data._id}`).set('Authorization',`Bearer ${managerToken}`).send({images:[]});assert.equal(samePhoto.status,200);assert.equal(samePhoto.body.data.imageIllustrative,true);
    const photoEdit=await api.patch(`/api/packages/${pkg.body.data._id}`).set('Authorization',`Bearer ${managerToken}`).send({images:['https://example.com/actual-photo.jpg']});assert.equal(photoEdit.status,200);assert.equal(photoEdit.body.data.imageIllustrative,undefined);
    const adminPackages=await api.get('/api/dashboard/admin/packages?sort=price-asc&page=1&limit=1').set('Authorization',`Bearer ${adminToken}`);assert.equal(adminPackages.status,200);assert.equal(adminPackages.body.total,1);assert.equal(adminPackages.body.pages,1);
    const users=await api.get('/api/dashboard/admin/users?role=manager&active=active&sort=name-asc&page=1&limit=1').set('Authorization',`Bearer ${adminToken}`);assert.equal(users.status,200);assert.equal(users.body.total,1);assert.equal(users.body.pages,1);assert.equal(users.body.data[0].role,'manager');
    const forbiddenUsers=await api.get('/api/dashboard/admin/users').set('Authorization',`Bearer ${customerToken}`);assert.equal(forbiddenUsers.status,403);
    const list=await api.get('/api/packages?search=Celebration&category=Birthday&minPrice=400&sort=price-asc');
    assert.equal(list.body.total,1);
    const makeBooking=()=>api.post('/api/bookings').set('Authorization',`Bearer ${customerToken}`).send({packageId:String(pkg.body.data._id),eventType:'Birthday',eventDate:new Date(Date.now()+86400000).toISOString(),location:'Dhaka',guestCount:80,total:1});
    // Role is loaded from the database, not trusted from the JWT claim.
    const bookingBody={packageId:String(pkg.body.data._id),eventType:'Birthday',eventDate:new Date(Date.now()+86400000).toISOString(),location:'Dhaka',guestCount:80};
    assert.equal((await api.post('/api/bookings').send(bookingBody)).status,401);
    for(const roleToken of [managerToken,adminToken]){const deniedBooking=await api.post('/api/bookings').set('Authorization',`Bearer ${roleToken}`).send(bookingBody);assert.equal(deniedBooking.status,403);assert.equal(deniedBooking.body.error.code,'ONLY_CUSTOMERS');assert.match(deniedBooking.body.error.message,/Only customers can book/)}
    await db.collection('user').updateOne({_id:new ObjectId(customer.body.user.id)},{$set:{role:'manager'}});
    assert.equal((await api.post('/api/bookings').set('Authorization',`Bearer ${customerToken}`).send(bookingBody)).status,403,'database role overrides a customer claim');
    await db.collection('user').updateOne({_id:new ObjectId(customer.body.user.id)},{$unset:{role:''}});
    const roleless=await api.post('/api/bookings').set('Authorization',`Bearer ${customerToken}`).send(bookingBody);assert.equal(roleless.status,201,'a valid user with no stored role defaults to customer');await db.collection('bookings').deleteOne({_id:new ObjectId(roleless.body.data._id)});
    await db.collection('user').updateOne({_id:new ObjectId(customer.body.user.id)},{$set:{role:'customer'}});
    const booking=await makeBooking(); assert.equal(booking.status,201,JSON.stringify(booking.body)); assert.equal(booking.body.data.total,40000);
    const bookingId=booking.body.data._id;
    const shortReport=await api.post(`/api/bookings/${bookingId}/report`).set('Authorization',`Bearer ${customerToken}`).send({message:'short'});assert.equal(shortReport.status,400);
    const report=await api.post(`/api/bookings/${bookingId}/report`).set('Authorization',`Bearer ${customerToken}`).send({message:'Please check the delivery arrangements.'});assert.equal(report.status,200);
    const nonAdminFlag=await api.patch(`/api/dashboard/admin/bookings/${bookingId}/flag`).set('Authorization',`Bearer ${customerToken}`).send({flagged:true,note:'Review'});assert.equal(nonAdminFlag.status,403);
    const earlyPay=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'});assert.equal(earlyPay.status,409);
    const notOwner=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${managerToken}`).send({bookingId,phone:'01712345678'});assert.equal(notOwner.status,403);
    const outsider=await signup('outsider@example.com','admin');
    const outsiderToken=(await api.get('/api/auth/token').set('Cookie',outsider.headers['set-cookie'])).body.token;
    const outsiderReport=await api.post(`/api/bookings/${bookingId}/report`).set('Authorization',`Bearer ${outsiderToken}`).send({message:'This should not be allowed.'});assert.equal(outsiderReport.status,404);
    const flag=await api.patch(`/api/dashboard/admin/bookings/${bookingId}/flag`).set('Authorization',`Bearer ${adminToken}`).send({flagged:true,note:'Needs manual review'});assert.equal(flag.status,200);assert.equal(flag.body.data.reviewFlag.note,'Needs manual review');
    const ownerView=await api.get(`/api/bookings/${bookingId}`).set('Authorization',`Bearer ${customerToken}`);assert.equal(ownerView.body.data.reportedIssue.message,'Please check the delivery arrangements.');assert.equal(ownerView.body.data.reviewFlag,undefined);
    const managerView=await api.get(`/api/bookings/${bookingId}`).set('Authorization',`Bearer ${managerToken}`);assert.equal(managerView.body.data.reportedIssue,undefined);assert.equal(managerView.body.data.reviewFlag,undefined);
    const unflag=await api.patch(`/api/dashboard/admin/bookings/${bookingId}/flag`).set('Authorization',`Bearer ${adminToken}`).send({flagged:false});assert.equal(unflag.status,200);assert.equal(unflag.body.data.reviewFlag,null);
    const forbidden=await api.get(`/api/bookings/${bookingId}`).set('Authorization',`Bearer ${outsiderToken}`); assert.equal(forbidden.status,404);
    const profileRole=await api.patch('/api/dashboard/profile').set('Authorization',`Bearer ${customerToken}`).send({name:'New Name',role:'admin'});assert.equal(profileRole.status,400);const profileBusiness=await api.patch('/api/dashboard/profile').set('Authorization',`Bearer ${customerToken}`).send({businessName:'Not a manager'});assert.equal(profileBusiness.status,403);
    const roleChange=await api.patch(`/api/dashboard/admin/users/${managerId}`).set('Authorization',`Bearer ${customerToken}`).send({role:'admin'}); assert.equal(roleChange.status,403);
    const earlyReview=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'}); assert.equal(earlyReview.status,403);
    const invalid=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Completed'}); assert.equal(invalid.status,409);
    for (const status of ['Confirmed','Preparation','In Progress','Completed']) {const response=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status});assert.equal(response.status,200,JSON.stringify(response.body));}
    // Aggregated summaries remain role scoped and expose unpaid completed work.
    for(const token of [customerToken,managerToken,adminToken]){const summary=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${token}`);assert.equal(summary.status,200);assert.equal(summary.body.data.statuses.find(s=>s._id==='Completed')?.count,1);assert.equal(summary.body.data.awaiting.count,1);assert.equal(summary.body.data.awaiting.amount,40000);assert.equal(summary.body.data.popular[0].count,1)}
    const outsideSummary=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${outsiderToken}`);assert.equal(outsideSummary.body.data.statuses.length,0);assert.equal(outsideSummary.body.data.awaiting.count,0);
    const noFakePaid=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Paid'});assert.equal(noFakePaid.status,400);
    const [first,second]=await Promise.all([api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'}),api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'})]);
    assert.ok([200,201,409].includes(first.status));assert.ok([200,201,409].includes(second.status));assert.equal(gatewayCalls,1,'only one gateway session is created');
    assert.equal(callbackUrl,'https://example.com/api/payments/callback/result');
    let stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Pending');
    validAmount='1.00';const forged=await api.post('/api/payments/ipn').send({order_id:gatewayOrderId});assert.equal(forged.status,400);stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Pending');
    validAmount='40000.00';currency='USD';const wrongCurrency=await api.post('/api/payments/ipn').send({order_id:gatewayOrderId});assert.equal(wrongCurrency.status,400);
    currency='BDT';providerCode='1002';bankStatus='Pending';transactionStatus='Pending';const pending=await api.get(`/api/payments/callback/result?order_id=${gatewayOrderId}`);assert.equal(pending.status,303);assert.match(pending.headers.location,/payment=pending/);
    providerCode='1000';bankStatus='Success';transactionStatus='Success';const verified=await api.post('/api/payments/ipn').send({order_id:gatewayOrderId});assert.equal(verified.status,200,JSON.stringify(verified.body));
    const duplicateIpn=await api.post('/api/payments/ipn').send({order_id:gatewayOrderId});assert.equal(duplicateIpn.status,200);
    stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Paid');
    const transactionList=await api.get('/api/dashboard/transactions').set('Authorization',`Bearer ${customerToken}`);assert.equal(transactionList.status,200);assert.equal(transactionList.body.data.length,1);assert.equal(transactionList.body.data[0].sessionKey,undefined);const outsiderTransactions=await api.get('/api/dashboard/transactions').set('Authorization',`Bearer ${outsiderToken}`);assert.equal(outsiderTransactions.body.data.length,0);
    const successReturn=await api.get(`/api/payments/callback/result?order_id=${gatewayOrderId}`);assert.match(successReturn.headers.location,/\/payment\/success\?transaction=/);
    for(const token of [customerToken,managerToken,adminToken]){const list=await api.get('/api/dashboard/payments?search=Celebration').set('Authorization',`Bearer ${token}`);assert.equal(list.status,200,JSON.stringify(list.body));assert.equal(list.body.total,1);assert.equal(list.body.data[0].packageName,'Celebration Feast');assert.equal(list.body.summary.sandboxPaid,40000);assert.equal(list.body.summary.paid,0);const details=await api.get(`/api/dashboard/payments/${transactionId}`).set('Authorization',`Bearer ${token}`);assert.equal(details.status,200);assert.equal(details.body.data.gatewayUrl,undefined);}
    assert.equal((await api.get(`/api/dashboard/payments/${transactionId}`).set('Authorization',`Bearer ${outsiderToken}`)).status,404);
    assert.equal((await api.get('/api/dashboard/payments').set('Authorization',`Bearer ${outsiderToken}`)).body.total,0);
    assert.equal((await api.get('/api/dashboard/payments?dateFrom=2027-12-31&dateTo=2027-01-01').set('Authorization',`Bearer ${adminToken}`)).status,400);
    const sandboxStats=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${customerToken}`);assert.equal(sandboxStats.body.data.sandboxMonthly.at(-1).revenue,40000);await db.collection('transactions').insertOne({transactionId:'legacy-without-date',bookingId:new ObjectId().toString(),customerId:customer.body.user.id,managerId,status:'Paid',amount:100,environment:'sandbox'});const legacyChart=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${customerToken}`);assert.ok(legacyChart.body.data.sandboxMonthly.every(m=>typeof m._id==='string'));await db.collection('transactions').deleteOne({transactionId:'legacy-without-date'});
    const doublePay=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'});assert.equal(doublePay.status,409);
    for(const [code,bank,state,expected] of [['1001','Failed','Failed','fail'],['1061','Cancel','Canceled','cancel']]){
      const booking2=await makeBooking();assert.equal(booking2.status,201);const id2=booking2.body.data._id;
      await api.patch(`/api/bookings/${id2}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Confirmed'});
      providerCode=code;bankStatus=bank;transactionStatus=state;
      const init=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId:id2,phone:'01712345678'});assert.equal(init.status,201,JSON.stringify(init.body));
      const returned=await api.get(`/api/payments/callback/result?order_id=${gatewayOrderId}`);assert.equal(returned.status,303);assert.match(returned.headers.location,new RegExp(`/payment/${expected==='fail'?'failed':'cancelled'}\\?transaction=`));
      const after=await db.collection('bookings').findOne({_id:new ObjectId(id2)});assert.equal(after.status,'Confirmed');assert.equal(after.paymentStatus,'Unpaid');
      assert.equal((await db.collection('transactions').findOne({transactionId})).status,'Failed');const filtered=await api.get(`/api/dashboard/payments?status=${expected==='cancel'?'Cancelled':'Failed'}`).set('Authorization',`Bearer ${customerToken}`);assert.equal(filtered.body.total,1);assert.equal(filtered.body.data[0].status,expected==='cancel'?'Cancelled':'Failed');
      await db.collection('bookings').deleteOne({_id:new ObjectId(id2)});await db.collection('transactions').deleteOne({transactionId});await db.collection('notifications').deleteMany({bookingId:id2});
    }
    // If the browser return is lost, retry verifies the existing provider order, not a new checkout.
    {
      const b3=await makeBooking();const id3=b3.body.data._id;await api.patch(`/api/bookings/${id3}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Confirmed'});
      providerCode='1000';bankStatus='Success';transactionStatus='Success';const start=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId:id3,phone:'01712345678'});assert.equal(start.status,201);const before=gatewayCalls;
      const resume=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId:id3,phone:'01712345678'});assert.equal(resume.status,200);assert.equal(resume.body.data.status,'Paid');assert.equal(gatewayCalls,before);assert.equal((await db.collection('bookings').findOne({_id:new ObjectId(id3)})).paymentStatus,'Paid');
      await db.collection('bookings').deleteOne({_id:new ObjectId(id3)});await db.collection('transactions').deleteOne({transactionId});await db.collection('notifications').deleteMany({bookingId:id3});
    }
    const review=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'});assert.equal(review.status,201,JSON.stringify(review.body));
    const repeatReview=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'});assert.equal(repeatReview.status,409);
    const notices=await api.get('/api/notifications').set('Authorization',`Bearer ${customerToken}`);assert.equal(notices.body.data.length,5);
    const customerId=customer.body.user.id;
    await db.collection('transactions').insertMany(Array.from({length:25},(_,i)=>({transactionId:`history-${i}`,bookingId:new ObjectId().toString(),customerId,status:'Paid',amount:100,paidAt:new Date(Date.UTC(2020,i,1))})));
    const paged=await api.get('/api/dashboard/transactions?search=history-&sort=oldest&page=2&limit=10').set('Authorization',`Bearer ${customerToken}`);assert.equal(paged.status,200);assert.equal(paged.body.total,25);assert.equal(paged.body.data.length,10);assert.equal(paged.body.pages,3);assert.equal(paged.body.data[0].transactionId,'history-10');
    const scoped=await api.get('/api/dashboard/transactions?search=history-').set('Authorization',`Bearer ${outsiderToken}`);assert.equal(scoped.body.total,0);
    const workspacePage=await api.get('/api/dashboard/payments?search=history-&sort=oldest&page=2&limit=10').set('Authorization',`Bearer ${customerToken}`);assert.equal(workspacePage.status,200);assert.equal(workspacePage.body.total,25);assert.equal(workspacePage.body.data.length,10);assert.equal(workspacePage.body.pages,3);
    const unrelatedManager=await api.get('/api/dashboard/payments?search=history-').set('Authorization',`Bearer ${managerToken}`);assert.equal(unrelatedManager.body.total,0);
    const allHistory=await api.get('/api/dashboard/payments?search=history-').set('Authorization',`Bearer ${adminToken}`);assert.equal(allHistory.body.total,25);
    const escaped=await api.get('/api/dashboard/payments?search=%28').set('Authorization',`Bearer ${adminToken}`);assert.equal(escaped.status,200);
    const dates=await api.get('/api/dashboard/payments?dateFrom=2000-01-01&dateTo=2000-12-31').set('Authorization',`Bearer ${adminToken}`);assert.equal(dates.body.total,0);

    const adminSort=await api.get('/api/dashboard/admin/bookings?sort=event-asc').set('Authorization',`Bearer ${adminToken}`);assert.equal(adminSort.status,200);
    const stats=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${customerToken}`);assert.equal(stats.status,200);assert.equal(stats.body.data.monthly.length,24);assert.equal(stats.body.data.monthly.some(x=>x._id==='2020-01'),false);assert.equal(stats.body.data.monthly.at(-1)._id,'2022-01');assert.equal(stats.body.data.monthly.some(x=>x._id===new Date().toISOString().slice(0,7)),false,'sandbox revenue must be excluded');assert.equal(stats.body.data.trends.bookings.current,1);assert.equal(stats.body.data.trends.bookings.previous,0);const outsiderStats=await api.get('/api/dashboard/stats').set('Authorization',`Bearer ${outsiderToken}`);assert.equal(outsiderStats.body.data.trends.bookings.current,0);
    const cancel=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${customerToken}`).send({status:'Cancelled'});assert.equal(cancel.status,409);
  } finally {await new Promise(resolve=>server.close(resolve));await mongo.close();await memory.stop();globalThis.fetch=realFetch;}
});
