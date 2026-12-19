// Run explicitly during deployment, not on each serverless cold start.
import {mongo,db} from '../db.js';
async function main(){await mongo.connect();try{await Promise.all([
 db.collection('bookings').createIndexes([{key:{customerId:1},name:'dashboard_customer'},{key:{managerId:1},name:'dashboard_manager'}]),
 db.collection('transactions').createIndexes([{key:{status:1,paidAt:1},name:'dashboard_paid'},{key:{customerId:1,status:1,paidAt:1},name:'dashboard_customer_paid'},{key:{managerId:1,status:1,paidAt:1},name:'dashboard_manager_paid'}]),
 db.collection('packages').createIndex({managerId:1,deleted:1},{name:'dashboard_manager_packages'}),
 db.collection('user').createIndex({role:1},{name:'dashboard_user_role'})
 ]);console.log('Dashboard indexes are ready.')}finally{await mongo.close()}}
main().catch(e=>{console.error(e);process.exitCode=1});
