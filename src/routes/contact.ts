import {Router} from 'express';
import {createHmac} from 'node:crypto';
import {z} from 'zod';
import {db} from '../db.js';
import {config} from '../config.js';
import {verifyJWT,requireRole} from '../middleware/auth.js';
export const contact=Router();
const schema=z.object({name:z.string().trim().min(2,'Please enter your name.').max(100),email:z.email('Please enter a valid email.').max(254),phone:z.string().trim().max(30).regex(/^[+()\d .-]*$/,'Please enter a valid phone number.').optional(),subject:z.enum(['Booking help','Payment','Become a partner','Feedback','Other']),message:z.string().trim().min(10,'Please write at least 10 characters.').max(3000),website:z.string().max(500).optional()}).strict();
contact.post('/contact',async(req,res)=>{
 // Durable, atomic fixed-window limit for serverless instances. Never store raw IP.
 const now=Date.now(),window=Math.floor(now/900000);const ip=req.ip||'unknown';const key=createHmac('sha256',config.BETTER_AUTH_SECRET).update(`${window}:${ip}`).digest('hex');
 const count=await db.collection<{_id:string;count:number;expiresAt:Date}>('contactRateLimits').findOneAndUpdate({_id:key},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((window+2)*900000)}},{upsert:true,returnDocument:'after'});
 if(!count||count.count>5){res.set('Retry-After',String(Math.ceil(((window+1)*900000-now)/1000))).status(429).json({error:{code:'RATE_LIMITED',message:'Too many messages. Please try again later.'}});return;}
 const body=schema.parse(req.body);if(body.website){res.status(202).json({ok:true});return;}
 const {website:_,...message}=body;await db.collection('messages').insertOne({...message,createdAt:new Date()});res.status(201).json({ok:true});
});
contact.get('/dashboard/admin/messages',verifyJWT,requireRole('admin'),async(req,res)=>{const {page}=z.object({page:z.coerce.number().int().min(1).default(1)}).parse(req.query);const [data,total]=await Promise.all([db.collection('messages').find().sort({createdAt:-1,_id:-1}).skip((page-1)*20).limit(20).toArray(),db.collection('messages').countDocuments()]);res.set('Cache-Control','no-store').json({data,total,page,pages:Math.ceil(total/20)});});
