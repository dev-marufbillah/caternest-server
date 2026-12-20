import { config } from '../config.js';

// Sandbox-only adapter. Credentials and provider endpoints are server configuration.
const sandboxApi='https://sandbox.shurjopayment.com';
const sandboxCheckout='https://sandbox.securepay.shurjopayment.com';
function callbackOrigin(){try{if(!config.PUBLIC_API_URL)return null;const u=new URL(config.PUBLIC_API_URL);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname.replace(/\//g,''))return null;return u.origin}catch{return null}}
export function gatewayConfigured(){return config.PAYMENT_GATEWAY==='shurjopay'&&config.SHURJOPAY_BASE_URL===sandboxApi&&Boolean(config.SHURJOPAY_USERNAME?.trim()&&config.SHURJOPAY_PASSWORD?.trim()&&config.SHURJOPAY_PREFIX?.trim()&&callbackOrigin())}
async function post(path:string,body:unknown,token?:string){if(!gatewayConfigured())throw new Error('Sandbox gateway not configured');const response=await fetch(`${sandboxApi}${path}`,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),redirect:'error'});if(!response.ok)throw new Error('Gateway request failed');return await response.json() as unknown}
async function authorization(){const data=await post('/api/get_token',{username:config.SHURJOPAY_USERNAME,password:config.SHURJOPAY_PASSWORD}) as {token?:unknown;store_id?:unknown};if(typeof data.token!=='string'||!data.token||!['string','number'].includes(typeof data.store_id))throw new Error('Gateway authentication failed');return {token:data.token,storeId:data.store_id}}
export async function createSession(input:{transactionId:string;amount:number;name:string;email:string;phone:string;address:string}){
 const origin=callbackOrigin();if(!origin)throw new Error('Public HTTPS callback origin required');const {token,storeId}=await authorization();
 const data=await post('/api/secret-pay',{prefix:config.SHURJOPAY_PREFIX,token,store_id:storeId,return_url:`${origin}/api/payments/callback/result`,cancel_url:`${origin}/api/payments/callback/cancel`,amount:input.amount,order_id:input.transactionId,currency:'BDT',customer_name:input.name.slice(0,100),customer_email:input.email.slice(0,100),customer_phone:input.phone,customer_address:input.address.slice(0,200),customer_city:'Dhaka',customer_post_code:'1200',client_ip:'127.0.0.1'},token) as {checkout_url?:unknown;sp_order_id?:unknown;customer_order_id?:unknown;amount?:unknown;currency?:unknown};
 if(typeof data.checkout_url!=='string'||typeof data.sp_order_id!=='string'||data.customer_order_id!==input.transactionId||Number(data.amount)!==input.amount||data.currency!=='BDT'||!/^[A-Za-z0-9_-]{1,80}$/.test(data.sp_order_id))throw new Error('Invalid checkout response');
 const url=new URL(data.checkout_url);if(url.origin!==sandboxCheckout||url.username||url.password||!url.pathname.startsWith('/spaycheckout/'))throw new Error('Unexpected checkout destination');
 return {url:url.toString(),gatewayOrderId:data.sp_order_id};
}
export type Verification={order_id?:string;customer_order_id?:string;amount?:string|number;currency?:string;sp_code?:string|number;bank_status?:string;transaction_status?:string};
export async function validatePayment(gatewayOrderId:string){const {token}=await authorization();const result=await post('/api/verification',{order_id:gatewayOrderId},token);if(!Array.isArray(result)||result.length!==1||typeof result[0]!=='object'||!result[0])throw new Error('Gateway verification unavailable');return result[0] as Verification}
