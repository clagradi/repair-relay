import { App } from './app.js';

const empty = { type:'object',properties:{},additionalProperties:false };
export function registerActions(actions) {
  const add = (name,description,effect,inputSchema,execute) => actions.register({name,description,effect,inputSchema,execute});
  add('get_repair_state','Read the actual demonstration ticket, catalogues, plan, hold version, expiry and repair record. Call before giving a resource, time, status or reference. This page represents fictional providers only.','read',empty,()=>App.page.snapshot());
  add('find_complete_kit','Find one matching part, toolkit and volunteer in a shared time window for the current ticket. Changes only this tab’s proposed plan. Refuses unknown revision and incomplete kits. Does not reserve anything.','write',empty,()=>App.page.findPlan());
  add('hold_complete_kit','Hold every resource in the current complete plan for five minutes. Read get_repair_state in this turn first and pass its version. Releases earlier holds if another provider refuses. Changes only reversible demo resources in this tab.','write',{
    type:'object',properties:{expectedVersion:{type:'integer',minimum:0}},required:['expectedVersion'],additionalProperties:false,
  },args=>App.page.hold(args));
  add('confirm_demo_session','Confirm all three fictional reservations after the visitor reviews the browser dialog. In this turn read get_repair_state first, then pass the exact leaseId and version. Refuses stale or expired holds. No real appointment or charge is created.','irreversible',{
    type:'object',properties:{leaseId:{type:'string',minLength:1,maxLength:100},expectedVersion:{type:'integer',minimum:0}},required:['leaseId','expectedVersion'],additionalProperties:false,
  },args=>App.page.confirm(args));
  add('release_demo_kit','Release every hold or reversible demonstration reservation for the current repair request. May be used only when the visitor asks. A failed release remains unresolved. Changes no real provider data.','write',empty,()=>App.page.release());
}
