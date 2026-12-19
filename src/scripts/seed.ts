import { auth } from '../auth.js';
import { connectDatabase, db, mongo } from '../db.js';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { categoryDefaults, defaultFaqs } from './category-defaults.js';
import {packageMedia,categoryMedia} from './package-media.js';
const env=z.object({SEED_ADMIN_EMAIL:z.email(),SEED_ADMIN_PASSWORD:z.string().min(10),SEED_MANAGER_ONE_EMAIL:z.email(),SEED_MANAGER_ONE_PASSWORD:z.string().min(10),SEED_MANAGER_TWO_EMAIL:z.email(),SEED_MANAGER_TWO_PASSWORD:z.string().min(10)}).parse(process.env);

const offerings=[['Classic Wedding Table','Wedding',1250,100],['Golden Wedding Feast','Wedding',1800,150],['Corporate Lunch Table','Corporate',650,30],['Executive Gathering','Corporate',900,40],['Birthday Celebration','Birthday',500,40],['Birthday Grand Feast','Birthday',850,60],['Garden Grill','Outdoor',750,40],['Outdoor Picnic','Outdoor',550,30],['Family Classics','Family Gathering',600,20],['Family Celebration','Family Gathering',800,35]] as const;
async function seedUser(email:string,password:string,name:string,role:'manager'|'admin') {let user=await db.collection('user').findOne({email});if(!user){const created=await auth.api.signUpEmail({body:{name,email,password}});user=await db.collection('user').findOne({_id:new ObjectId(created.user.id)});}if(!user)throw new Error('Could not create seed user');await db.collection('user').updateOne({_id:user._id},{$set:{role,active:true,...(role==='manager'?{businessName:name}: {})}});return String(user._id);}
await connectDatabase();
try {
 await seedUser(env.SEED_ADMIN_EMAIL,env.SEED_ADMIN_PASSWORD,'CaterNest Administrator','admin');
 const managers=[await seedUser(env.SEED_MANAGER_ONE_EMAIL,env.SEED_MANAGER_ONE_PASSWORD,'Saffron Table','manager'),await seedUser(env.SEED_MANAGER_TWO_EMAIL,env.SEED_MANAGER_TWO_PASSWORD,'Olive Grove Catering','manager')];
 for(const c of categoryDefaults)await db.collection('categories').updateOne({name:c.name},{$setOnInsert:{name:c.name,description:`Catering for ${c.label} events.`,image:categoryMedia[c.name]||'',shortNote:c.shortNote,details:c.details,highlights:c.highlights,faqs:defaultFaqs,deleted:false,createdAt:new Date()}},{upsert:true});
 for(const [index,[name,category,pricePerPerson,minGuests]] of offerings.entries()){const found=await db.collection('categories').findOne({name:category});if(!found)throw new Error(`Category missing: ${category}`);await db.collection('packages').updateOne({name,seeded:true},{$setOnInsert:{name,description:`A considered ${category.toLowerCase()} menu for bringing people together.`,categoryId:String(found._id),pricePerPerson,minGuests,images:packageMedia[name]||[],imageIllustrative:true,menuItems:[{name:'Fragrant rice',description:'Aromatic rice prepared for sharing.',category:'Main',image:''},{name:'Seasonal vegetables',description:'Fresh vegetables with house spices.',category:'Side',image:''},{name:'Sweet finish',description:'A traditional sweet to end the meal.',category:'Dessert',image:''}],managerId:managers[index%2],visible:true,deleted:false,seeded:true,createdAt:new Date(),updatedAt:new Date()}},{upsert:true});}
 console.log('CaterNest seed completed. Existing accounts were not given new passwords.');
}finally{await mongo.close();}
