import {supabase,state,notify,today,refresh} from './app.js?v=322';
import {mountCRM} from './crm-v30.js?v=322';
mountCRM({db:supabase,isAdmin:()=>state.role==='admin',notify,today,afterChange:async()=>{await refresh();window.dispatchEvent(new Event('bolhas:catalog-changed'));}});
