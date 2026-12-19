import { connectDatabase, db, mongo } from '../db.js';
// Only add an explicitly illustrative photo where an existing seed listing has no photo.
const image='https://caternest-client.vercel.app/media/journey/buffet.jpg';
await connectDatabase();
try {
 const result=await db.collection('packages').updateMany({seeded:true,deleted:{$ne:true},$or:[{images:{$exists:false}},{images:{$size:0}}]},{$set:{images:[image],imageIllustrative:true,updatedAt:new Date()}});
 console.log(`Added illustrative photo to ${result.modifiedCount} seed packages. Existing photos were preserved.`);
} finally {await mongo.close()}
