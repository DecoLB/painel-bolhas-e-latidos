import {supabase,state,notify,today,refresh} from './app.js?v=321';
import {mountCRM} from './crm-v30.js?v=321';
mountCRM({db:supabase,isAdmin:()=>state.role==='admin',notify,today,afterChange:async()=>{await refresh();window.dispatchEvent(new Event('bolhas:catalog-changed'));}});
