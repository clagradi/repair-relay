import { PROVIDERS, DEFAULT_TICKET } from '../lib/fixtures.mjs';

/** Public facts only. A peer cannot read or change the visitor’s ticket or reservations. */
export function registerActions(actions) {
  actions.register({
    name:'get_repair_state',effect:'read',availability:'bridge',callerOrigins:['*'],
    description:'Read the publicly displayed fictional repair capabilities, baseline demo catalogues and example ticket. This bridge cannot see any visitor’s current plan, hold, personal data or confirmation. For interactive reservations open this site’s page.',
    inputSchema:{type:'object',properties:{},additionalProperties:false},
    execute:()=>({demo:true,visibility:'public-baseline-only',exampleTicket:structuredClone(DEFAULT_TICKET),catalogues:structuredClone(PROVIDERS),
      limitations:['No current visitor plan or hold is shared.','No real inventory or repair service is connected.','A peer cannot reserve or confirm on the visitor’s behalf.']})
  });
}
