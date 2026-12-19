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
  process.env.PUBLIC_API_URL = 'https://example.com';
  process.env.SSLCOMMERZ_STORE_ID = 'sandbox-id';
  process.env.SSLCOMMERZ_STORE_PASSWORD = 'sandbox-password';
  const realFetch = globalThis.fetch;
  let gatewayCalls=0; let transactionId=''; let validAmount='40000.00';
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if(url.startsWith('https://sandbox.sslcommerz.com/gwprocess/v4/api.php')) { gatewayCalls++; transactionId=new URLSearchParams(options.body).get('tran_id'); return Response.json({status:'SUCCESS',GatewayPageURL:'https://sandbox.sslcommerz.com/checkout/demo',sessionkey:'demo-session'}); }
    if(url.startsWith('https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php')) return Response.json({status:'VALID',tran_id:transactionId,amount:validAmount,currency_type:'BDT',risk_level:'0',val_id:'verified-id'});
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
    const category=await db.collection('categories').insertOne({name:'Birthday',deleted:false});
    const pkg=await api.post('/api/packages').set('Authorization',`Bearer ${managerToken}`).send({name:'Celebration Feast',description:'A carefully prepared birthday meal.',categoryId:String(category.insertedId),pricePerPerson:500,minGuests:20,images:[],menuItems:[{name:'Rice',description:'Steamed rice',category:'Main'}]});
    assert.equal(pkg.status,201,JSON.stringify(pkg.body));
    const list=await api.get('/api/packages?search=Celebration&category=Birthday&minPrice=400&sort=price-asc');
    assert.equal(list.body.total,1);
    const makeBooking=()=>api.post('/api/bookings').set('Authorization',`Bearer ${customerToken}`).send({packageId:String(pkg.body.data._id),eventType:'Birthday',eventDate:new Date(Date.now()+86400000).toISOString(),location:'Dhaka',guestCount:80,total:1});
    const booking=await makeBooking(); assert.equal(booking.status,201,JSON.stringify(booking.body)); assert.equal(booking.body.data.total,40000);
    const bookingId=booking.body.data._id;
    const earlyPay=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'});assert.equal(earlyPay.status,409);
    const notOwner=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${managerToken}`).send({bookingId,phone:'01712345678'});assert.equal(notOwner.status,403);
    const outsider=await signup('outsider@example.com','admin');
    const outsiderToken=(await api.get('/api/auth/token').set('Cookie',outsider.headers['set-cookie'])).body.token;
    const forbidden=await api.get(`/api/bookings/${bookingId}`).set('Authorization',`Bearer ${outsiderToken}`); assert.equal(forbidden.status,404);
    const profileRole=await api.patch('/api/dashboard/profile').set('Authorization',`Bearer ${customerToken}`).send({name:'New Name',role:'admin'});assert.equal(profileRole.status,400);const profileBusiness=await api.patch('/api/dashboard/profile').set('Authorization',`Bearer ${customerToken}`).send({businessName:'Not a manager'});assert.equal(profileBusiness.status,403);
    const roleChange=await api.patch(`/api/dashboard/admin/users/${managerId}`).set('Authorization',`Bearer ${customerToken}`).send({role:'admin'}); assert.equal(roleChange.status,403);
    const earlyReview=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'}); assert.equal(earlyReview.status,403);
    const invalid=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Completed'}); assert.equal(invalid.status,409);
    for (const status of ['Confirmed','Preparation','In Progress','Completed']) {const response=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status});assert.equal(response.status,200,JSON.stringify(response.body));}
    const noFakePaid=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${managerToken}`).send({status:'Paid'});assert.equal(noFakePaid.status,400);
    const [first,second]=await Promise.all([api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'}),api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'})]);
    assert.ok([200,201,409].includes(first.status));assert.ok([200,201,409].includes(second.status));assert.equal(gatewayCalls,1,'only one gateway session is created');
    let stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Pending');
    validAmount='1.00';const forged=await api.post('/api/payments/ipn').type('form').send({tran_id:transactionId,val_id:'verified-id'});assert.equal(forged.status,400);stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Pending');
    validAmount='40000.00';const verified=await api.post('/api/payments/ipn').type('form').send({tran_id:transactionId,val_id:'verified-id'});assert.equal(verified.status,200,JSON.stringify(verified.body));
    const duplicateIpn=await api.post('/api/payments/ipn').type('form').send({tran_id:transactionId,val_id:'verified-id'});assert.equal(duplicateIpn.status,200);
    stored=await db.collection('bookings').findOne({_id:new ObjectId(bookingId)});assert.equal(stored.paymentStatus,'Paid');
    const transactionList=await api.get('/api/dashboard/transactions').set('Authorization',`Bearer ${customerToken}`);assert.equal(transactionList.status,200);assert.equal(transactionList.body.data.length,1);assert.equal(transactionList.body.data[0].sessionKey,undefined);const outsiderTransactions=await api.get('/api/dashboard/transactions').set('Authorization',`Bearer ${outsiderToken}`);assert.equal(outsiderTransactions.body.data.length,0);
    const doublePay=await api.post('/api/payments/checkout').set('Authorization',`Bearer ${customerToken}`).send({bookingId,phone:'01712345678'});assert.equal(doublePay.status,409);
    const review=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'});assert.equal(review.status,201,JSON.stringify(review.body));
    const repeatReview=await api.post('/api/reviews').set('Authorization',`Bearer ${customerToken}`).send({bookingId,rating:5,comment:'A delicious family meal.'});assert.equal(repeatReview.status,409);
    const notices=await api.get('/api/notifications').set('Authorization',`Bearer ${customerToken}`);assert.equal(notices.body.data.length,5);
    const cancel=await api.patch(`/api/bookings/${bookingId}/status`).set('Authorization',`Bearer ${customerToken}`).send({status:'Cancelled'});assert.equal(cancel.status,409);
  } finally {await new Promise(resolve=>server.close(resolve));await mongo.close();await memory.stop();globalThis.fetch=realFetch;}
});
