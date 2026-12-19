import { config } from '../config.js';

const base = 'https://sandbox.sslcommerz.com';
function callbackOrigin() {
  if (!config.PUBLIC_API_URL) return null;
  try { const url=new URL(config.PUBLIC_API_URL); if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null; return url.toString().replace(/\/+$/,''); } catch { return null; }
}
export function gatewayConfigured() { return Boolean(config.SSLCOMMERZ_STORE_ID?.trim() && config.SSLCOMMERZ_STORE_PASSWORD?.trim() && callbackOrigin()); }
function credentials() {
  if (!gatewayConfigured()) throw new Error('Payment gateway not configured');
  return {store_id:config.SSLCOMMERZ_STORE_ID!,store_passwd:config.SSLCOMMERZ_STORE_PASSWORD!};
}
export async function createSession(input:{transactionId:string; amount:number; name:string; email:string; phone:string; address:string}) {
  const origin=callbackOrigin();
  if(!origin)throw new Error('A public HTTPS callback URL is required');
  const form = new URLSearchParams({...credentials(),total_amount:input.amount.toFixed(2),currency:'BDT',tran_id:input.transactionId,success_url:`${origin}/api/payments/callback/success`,fail_url:`${origin}/api/payments/callback/fail`,cancel_url:`${origin}/api/payments/callback/cancel`,ipn_url:`${origin}/api/payments/ipn`,shipping_method:'NO',product_name:'CaterNest event catering',product_category:'Catering',product_profile:'general',cus_name:input.name.slice(0,50),cus_email:input.email.slice(0,50),cus_add1:input.address.slice(0,50),cus_city:'Dhaka',cus_country:'Bangladesh',cus_phone:input.phone});
  const response=await fetch(`${base}/gwprocess/v4/api.php`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('Gateway session request failed');
  const data=await response.json() as {status?:string;GatewayPageURL?:string;sessionkey?:string};
  if(data.status!=='SUCCESS'||!data.GatewayPageURL||!data.sessionkey)throw new Error('Gateway did not create a checkout session');
  const url=new URL(data.GatewayPageURL);
  if(url.protocol!=='https:'||!(url.hostname==='sslcommerz.com'||url.hostname.endsWith('.sslcommerz.com')))throw new Error('Unexpected gateway URL');
  return {url:url.toString(),sessionKey:data.sessionkey};
}
export async function validatePayment(validationId:string) {
  const url = new URL(`${base}/validator/api/validationserverAPI.php`);
  url.search = new URLSearchParams({...credentials(),val_id:validationId,format:'json',v:'1'}).toString();
  const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('Gateway validation unavailable');
  return await response.json() as {status?:string;tran_id?:string;amount?:string;currency?:string;currency_type?:string;risk_level?:string;val_id?:string};
}
