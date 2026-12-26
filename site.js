import {installWriteReview, reviewWebsiteWrites} from './action-policy.js';
import {mountRuntimeProof} from './runtime-proof.js';
import { App, reviewKit } from './app.js';
import { mountWorkbenchRecord } from './assistant-state.js';
import { mountConversationGuide } from './assistant-guide.js';

export class AssistantMount {
  static async start() {
    const status = document.querySelector('#assistant-status');
    const base = new URL('./',import.meta.url).href;
    try {
      const { boot } = await import('./runtime/index.js');
      const {engine,trace} = await boot('#agent-app',{originUrl:base,sandboxWorkerUrl:new URL('runtime/sandbox-worker.js',base).href});
      AssistantMount.engine=engine;
      installWriteReview(engine.actions,reviewWebsiteWrites);
      mountWorkbenchRecord(engine);
      mountConversationGuide(engine,trace);
      const defaultReview=engine.onActionConfirm;
      engine.onActionConfirm=async items=>{
        if (items.length===1 && items[0].action==='confirm_demo_session' && items[0].origin===location.origin) return reviewKit(items[0].arguments);
        if (items.some(i=>i.action==='confirm_demo_session')) throw new Error('Confirm the kit by itself so the browser can show the exact reservations.');
        return defaultReview(items);
      };
      const needsKey=!engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey==='demo');
      status.textContent=needsKey ? 'Try the registered actions below without AI, or connect your model in AI model settings for free-form chat.' : 'Repair agent connected. The workbench record above the messages shows the actual reservation state.';
      const first=document.querySelector('#ns-msgs .ns-msg.bot');
      if (first) first.textContent=needsKey ? 'Connect a model to ask in your own words. You can already try the registered actions without AI. The workbench record shows what has actually happened.' : 'Ask about the fictional repair ticket or a complete kit. Check the workbench record above for the actual status. A held kit still needs your review before confirmation.';
      window.RepairRelay.agent={engine,trace};
      window.RepairRelay.proof=mountRuntimeProof(engine,trace);
      return engine;
    } catch (error) {
      status.textContent='The assistant could not load. The workbench is still available.';
      console.error('Repair agent could not start',error);
      return null;
    }
  }
}
