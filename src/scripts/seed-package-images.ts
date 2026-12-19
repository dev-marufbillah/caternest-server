import { connectDatabase, db, mongo } from '../db.js';
import {packageMedia,categoryMedia} from './package-media.js';
// Compare-and-set: only untouched seeded legacy covers, never manager changes.
const legacy='https://caternest-client.vercel.app/media/journey/buffet.jpg';
await connectDatabase();
try {
 let packages=0,categories=0;
 for(const [name,images] of Object.entries(packageMedia)){
  const r=await db.collection('packages').updateMany({name,seeded:true,deleted:{$ne:true},images:{$eq:[legacy]},imageIllustrative:true},{$set:{images,updatedAt:new Date()}});packages+=r.modifiedCount;
 }
 for(const [name,image] of Object.entries(categoryMedia)){
  const r=await db.collection('categories').updateMany({name,deleted:{$ne:true},image:''},{$set:{image}});categories+=r.modifiedCount;
 }
 console.log(`Updated ${packages} untouched seeded packages and ${categories} empty category images. Existing custom images were preserved.`);
} finally {await mongo.close()}
