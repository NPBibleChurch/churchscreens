/*!
 * docmd (v0.10.3)
 * Copyright (c) 2025-present docmd.io
 * License: MIT
 */
var DocmdAIAssistant=void(function(){if(typeof document>"u"||typeof window>"u")return;let s=document.currentScript,u="";s&&s.src&&(u=s.src.replace(/docmd-ai\.js(\?.*)?$/,"docmd-ai-core.js$1"));let a=null;function f(e){return String(e||"").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}function v(){if(u)return u;let e=document.querySelectorAll('script[src*="docmd-ai.js"]'),t=e[e.length-1];return t&&t.src?t.src.replace(/docmd-ai\.js(\?.*)?$/,"docmd-ai-core.js$1"):`${window.DOCMD_ROOT||"./"}assets/js/docmd-ai-core.js`}function c(e){if(window.__docmd_ai_instance)return m(window.__docmd_ai_instance,e),Promise.resolve(window.__docmd_ai_instance);if(a)return a.then(n=>(m(n,e),n));let t=document.getElementById("docmd-ai-bar-input"),l=t?t.value:"",p=document.activeElement===t;return a=new Promise((n,i)=>{let r=document.createElement("script");r.src=v(),r.defer=!0,r.onload=()=>{let o=window.__docmd_ai_instance,d=document.getElementById("docmd-ai-bar-input");if(d&&l&&!e?.query&&(d.value=l),(p||e?.focusBar)&&!e?.openDrawer&&d){d.focus();let _=d.value.length;try{d.setSelectionRange(_,_)}catch{}}m(o,e),n(o)},r.onerror=o=>{a=null,i(o)},document.body.appendChild(r)}),a}function m(e,t){!e||!t||(t.query?e.openWithQuery?.(t.query):t.openDrawer&&e.openDrawerPublic?.())}function w(){if(document.getElementById("docmd-ai-plugin-root"))return;let e=window.__docmd_ai_config||window.__DOCMD_AI_CONFIG__;if(!e||e.enabled===!1||e.assistant===!1||e.chat===!1)return;let t=window.__DOCMD_AI_I18N__||{},l=e.position||"bottom-center",p=f(e.placeholder||t["ai.inputPlaceholder"]||"Ask AI Assistant..."),n=document.createElement("div");n.id="docmd-ai-plugin-root",n.className=`pos-${l}`,n.setAttribute("data-lazy-shell","true"),n.innerHTML=`
      <div class="docmd-ai-bar-wrap" id="docmd-ai-bar-wrap">
        <form class="docmd-ai-prompt-bar" id="docmd-ai-bar-form">
          <span class="docmd-ai-sparkle-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
          </span>
          <input type="text" class="docmd-ai-bar-input" id="docmd-ai-bar-input" placeholder="${p}" autocomplete="off" />
          <span class="docmd-ai-shortcut-badge">\u2318I</span>
          <button type="submit" class="docmd-ai-submit-btn" title="Send (Enter)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/></svg>
          </button>
        </form>
      </div>
    `,document.body.appendChild(n),n.addEventListener("pointerenter",()=>{c()},{once:!0});let i=n.querySelector("#docmd-ai-bar-input");i?.addEventListener("focus",()=>{c({focusBar:!0})},{once:!0}),n.querySelector("#docmd-ai-bar-form")?.addEventListener("submit",o=>{o.preventDefault();let d=i?.value.trim()||"";if(!d){c({openDrawer:!0});return}i&&(i.value=""),c({openDrawer:!0,query:d})});let r=o=>{if(window.__docmd_ai_instance){document.removeEventListener("keydown",r);return}(o.metaKey||o.ctrlKey)&&o.key.toLowerCase()==="i"&&(o.preventDefault(),document.removeEventListener("keydown",r),c({openDrawer:!0}))};document.addEventListener("keydown",r)}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",w,{once:!0}):w()})();
