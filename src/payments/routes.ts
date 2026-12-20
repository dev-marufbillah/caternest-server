import { Router, type Request, type Response } from 'express';
import { ObjectId } from 'mongodb';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireRole, verifyJWT } from '../middleware/auth.js';
import { bdtToUsdCents, createStripeCheckout, stripeClient, verifyStripeCheckout } from './stripe-checkout.js';
import type Stripe from 'stripe';

export const payments=Router();
const id=z.string().refine(ObjectId.isValid,'Invalid identifier');
const sessionId=z.string().regex(/^cs_test_[A-Za-z0-9_]{1,240}$/);
const conflict=(message:string)=>({error:{code:'PAYMENT_UNAVAILABLE',message}});
const payable=['Confirmed','Preparation','In Progress','Completed'];

async function recordPaid(session:Stripe.Checkout.Session){
 const t=await db.collection('transactions').findOne({gatewayOrderId:session.id,provider:'stripe',environment:'sandbox'});
 if(!t || !verifyStripeCheckout(session,{sessionId:t.gatewayOrderId,bookingId:t.bookingId,transactionId:t.transactionId,customerId:t.customerId,amountBDT:t.amount}))return null;
 const now=new Date();
 // Atomic claim prevents cancellation from racing a verified payment. Retrying repairs either write.
 const claimed=await db.collection('transactions').updateOne({transactionId:t.transactionId,status:{$in:['Pending','Paid']}},{$set:{status:'Paid'},$min:{paidAt:now},$unset:{gatewayUrl:''}});
 if(!claimed.matchedCount)return null;
 const booking=await db.collection('bookings').findOneAndUpdate({_id:new ObjectId(t.bookingId),paymentTransactionId:t.transactionId,paymentStatus:{$in:['Pending','Paid']}},{$set:{paymentStatus:'Paid',paymentEnvironment:'sandbox',updatedAt:now},$min:{paidAt:now}},{returnDocument:'after'});
 if(!booking)throw new Error('Paid booking reconciliation required');
 await db.collection('notifications').updateOne({paymentTransactionId:t.transactionId,userId:t.customerId},{$setOnInsert:{paymentTransactionId:t.transactionId,userId:t.customerId,bookingId:t.bookingId,message:'Stripe test payment verified. No real money was transferred.',read:false,createdAt:now}},{upsert:true});
 return t.transactionId as string;
}

payments.post('/checkout',verifyJWT,requireRole('customer'),async(req,res)=>{
 const body=z.object({bookingId:id}).parse(req.body);const bookingId=new ObjectId(body.bookingId);
 let booking=await db.collection('bookings').findOne({_id:bookingId,customerId:req.principal!.id});
 if(!booking){res.status(404).json(conflict('Booking not found.'));return}
 if(!payable.includes(booking.status)||booking.paymentStatus==='Paid'){res.status(409).json(conflict('Only confirmed, unpaid bookings can be paid.'));return}
 try{bdtToUsdCents(booking.total)}catch{res.status(400).json(conflict('Booking amount is outside the supported Stripe test range.'));return}
 const user=await db.collection('user').findOne({_id:new ObjectId(req.principal!.id)},{projection:{email:1}});
 if(!user?.email){res.status(400).json(conflict('Your profile needs an email address.'));return}
 let t=booking.paymentStatus==='Pending'?await db.collection('transactions').findOne({transactionId:booking.paymentTransactionId,bookingId:body.bookingId,customerId:req.principal!.id,provider:'stripe',status:'Pending'}):null;
 if(booking.paymentStatus==='Pending'&&!t){res.status(409).json(conflict('A previous payment needs reconciliation. Please contact support.'));return}
 if(!t){
  const transactionId=`CN${randomBytes(12).toString('hex')}`;
  booking=await db.collection('bookings').findOneAndUpdate({_id:bookingId,customerId:req.principal!.id,status:{$in:payable},paymentStatus:{$in:['Unpaid','Failed']}},{$set:{paymentStatus:'Pending',paymentTransactionId:transactionId,updatedAt:new Date()}},{returnDocument:'after'});
  if(!booking){res.status(409).json(conflict('A payment is already in progress.'));return}
  const transaction={transactionId,bookingId:body.bookingId,customerId:req.principal!.id,managerId:booking.managerId,amount:booking.total,currency:'BDT',status:'Pending',environment:'sandbox',provider:'stripe',createdAt:new Date()};
  try{await db.collection('transactions').insertOne(transaction);t=await db.collection('transactions').findOne({transactionId})}catch{res.status(503).json(conflict('Payment needs reconciliation. Please contact support.'));return}
 }
 try{
  let session:Stripe.Checkout.Session;
  if(t!.gatewayOrderId) session=await stripeClient().checkout.sessions.retrieve(t!.gatewayOrderId);
  else {if(Date.now()-new Date(t!.createdAt).getTime()>20*60*60*1000)throw new Error('Checkout requires manual reconciliation');session=await createStripeCheckout({bookingId:t!.bookingId,transactionId:t!.transactionId,customerId:t!.customerId,amountBDT:t!.amount,clientOrigin:config.CLIENT_ORIGIN,customerEmail:user.email});await db.collection('transactions').updateOne({transactionId:t!.transactionId,status:'Pending'},{$set:{gatewayOrderId:session.id}})}
  if(session.payment_status==='paid'){const result=await recordPaid(session);if(result){res.json({data:{status:'Paid'}});return}}
  if(session.status==='open'&&session.url&&new URL(session.url).origin==='https://checkout.stripe.com'){res.status(201).json({data:{url:session.url,status:'Pending'}});return}
  res.status(409).json(conflict('This checkout is no longer open. Please check its status.'));
 }catch{res.status(503).json(conflict('Stripe checkout could not be confirmed. Retry safely or contact support.'))}
});

payments.post('/stripe/verify',verifyJWT,requireRole('customer'),async(req,res)=>{
 const {sessionId:sid}=z.object({sessionId}).parse(req.body);
 const t=await db.collection('transactions').findOne({gatewayOrderId:sid,provider:'stripe',customerId:req.principal!.id});
 if(!t){res.status(404).json(conflict('Payment not found.'));return}
 try{const session=await stripeClient().checkout.sessions.retrieve(sid);const transactionId=await recordPaid(session);if(!transactionId){res.status(409).json(conflict('Payment has not been verified as paid.'));return}res.json({data:{transactionId,status:'Paid'}})}catch{res.status(503).json(conflict('Unable to verify payment. Please try again.'))}
});

payments.post('/stripe/cancel',verifyJWT,requireRole('customer'),async(req,res)=>{
 const {transactionId}=z.object({transactionId:z.string().regex(/^CN[a-f0-9]{24}$/)}).parse(req.body);
 const t=await db.collection('transactions').findOne({transactionId,provider:'stripe',customerId:req.principal!.id});if(!t){res.status(404).json(conflict('Payment not found.'));return}
 try{
  if(!t.gatewayOrderId){res.status(409).json(conflict('Checkout is still being created; retry later.'));return}
  let s=await stripeClient().checkout.sessions.retrieve(t.gatewayOrderId);
  // Stripe can clear last_payment_error when expiration cancels the intent.
  // Read it while the session is still open, then expire before releasing the booking.
  let failureKind:'cancel'|'fail'='cancel';
  if(s.status==='open'&&typeof s.payment_intent==='string'){const intent=await stripeClient().paymentIntents.retrieve(s.payment_intent);if(!intent.livemode&&intent.last_payment_error)failureKind='fail'}
  if(s.status==='open') {try{s=await stripeClient().checkout.sessions.expire(s.id)}catch{s=await stripeClient().checkout.sessions.retrieve(s.id)}}
  if(s.payment_status==='paid'){await recordPaid(s);res.status(409).json(conflict('This payment was completed. Check your payments.'));return}
  if(s.status!=='expired'){res.status(409).json(conflict('Payment is still being checked.'));return}
  const result=await db.collection('transactions').findOneAndUpdate({transactionId,status:{$in:['Pending','Failed']}},[{$set:{status:'Failed',failureKind:{$cond:[{$or:[{$eq:['$failureKind','fail']},{$literal:failureKind==='fail'}]},'fail','cancel']},updatedAt:new Date()}}],{returnDocument:'after'});
  if(!result){res.status(409).json(conflict('This payment is already being reconciled.'));return}
  await db.collection('bookings').updateOne({_id:new ObjectId(t.bookingId),paymentTransactionId:transactionId,paymentStatus:'Pending'},{$set:{paymentStatus:'Unpaid',updatedAt:new Date()},$unset:{paymentTransactionId:''}});
  res.json({data:{transactionId,status:result.failureKind==='fail'?'Failed':'Cancelled'}});
 }catch{res.status(503).json(conflict('Could not confirm cancellation. Please retry.'))}
});

export async function stripeWebhook(req:Request,res:Response){
 const secret=process.env.STRIPE_WEBHOOK_SECRET;const signature=req.header('stripe-signature');
 if(!secret){res.status(503).json(conflict('Stripe webhook is not configured.'));return}
 if(!signature||!Buffer.isBuffer(req.body)){res.status(400).json(conflict('Invalid webhook.'));return}
 let event:Stripe.Event;try{event=stripeClient().webhooks.constructEvent(req.body,signature,secret)}catch{res.status(400).json(conflict('Invalid webhook signature.'));return}
 if(event.livemode){res.status(400).json(conflict('Live mode is not accepted.'));return}
 try{if(event.type==='checkout.session.completed'){const sid=sessionId.parse(event.data.object.id);const session=await stripeClient().checkout.sessions.retrieve(sid);if(session.payment_status==='paid'&&!await recordPaid(session)){res.status(409).json(conflict('Unable to reconcile payment.'));return}}res.json({received:true})}catch{res.status(503).json(conflict('Webhook processing failed.'))}
}
