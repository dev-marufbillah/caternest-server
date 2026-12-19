// Add missing occasion copy without overwriting existing admin edits or reactivating deleted categories.
import {connectDatabase,db,mongo} from '../db.js';
import {categoryDefaults,defaultFaqs} from './category-defaults.js';
await connectDatabase();
try {for(const c of categoryDefaults){
 const col=db.collection('categories');
 await col.updateOne({name:c.name},{$setOnInsert:{name:c.name,description:`Catering for ${c.label} events.`,image:'',deleted:false,createdAt:new Date()}},{upsert:true});
 const defaults={shortNote:c.shortNote,details:c.details,highlights:c.highlights,faqs:defaultFaqs};
 for(const [key,value] of Object.entries(defaults))await col.updateOne({name:c.name,[key]:{$exists:false}},{$set:{[key]:value}});
 }console.log('Occasion category defaults added without overwriting existing fields.');
}finally{await mongo.close()}
