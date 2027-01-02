// r47: the page survives the browser translating it. Chrome (Android, desktop and iOS) and Safari translate a page by
// replacing its text nodes with their own <font> elements; React then removes or inserts beside a node that is no longer
// where it put it, and the browser throws NotFoundError ("Failed to execute 'removeChild' on 'Node'", "insertBefore",
// WebKit's "The object can not be found here."): the page crashed for a renter reading it in their language
// (/account/documents, /account/rewards, /pay/...). This inline script, in <head> before React runs, makes those two calls
// forgiving for a node that is not a child any more (the fix React's own issue 11538 gives): removing it again does
// nothing, and inserting before it appends at the end instead. Each such rescue is counted on window.__ccDomGuard.
// Installed once (a second run changes nothing). Plain text with no imports: inlined in the page (the Worker gives it
// the page's nonce), unit tested in Node with a fake Node (dom-guard.test.ts).

export const DOM_GUARD_SCRIPT = `(function(w){try{
var N=w.Node;if(typeof N!=='function'||!N.prototype||w.__ccDomGuard)return;w.__ccDomGuard={rescued:0};
var P=N.prototype,rc=P.removeChild,ib=P.insertBefore;
P.removeChild=function(c){if(c&&c.parentNode!==this){w.__ccDomGuard.rescued++;return c;}return rc.apply(this,arguments);};
P.insertBefore=function(n,r){if(r&&r.parentNode!==this){w.__ccDomGuard.rescued++;return ib.call(this,n,null);}return ib.apply(this,arguments);};
}catch(e){}})(window);`;

// REQ-1302 (Dec 25): a hydration error (React #418) names no part of the page, and an error in the page's frame comes before
// any listener of ours is mounted, so it was never reported. This watch, in <head> before React, keeps for such an error the
// elements React took out and put in at that moment (window.__ccHyd.r: noise.ts hydrationDiff compares them) and the errors
// that came before the listener (window.__ccHyd.e: Listener.tsx reports them). It stops 15 seconds after the page loaded.
// REQ-542 (Jan 2 2027): it also keeps what another script (an extension, an app's own browser) put in the page before React began
// (window.__ccHyd.p, worked out only when such an error comes). The browser's reader only adds at the end of an element that is
// still open (par: where each one stood then, a streamed part moves later), so a node put before another one, or in an element that was already closed, is not from our HTML. Left out: the head,
// React's own streamed parts (on a page that has some, they go before a comment or a template) and, directly in <body>, what React
// walks past there: all but a div put right before another div (else it excuses nothing: a difference of ours would pass with it).
// Two parts drawn again in one go are two errors over the same changes: the second gets them too.
export const HYDRATION_WATCH_SCRIPT = `(function(w){try{
if(w.__ccHyd||typeof w.MutationObserver!=='function')return;var h=w.__ccHyd={r:[],e:[],p:[],up:false},D=w.document,q=[],on=true,last=[];
var o=new w.MutationObserver(function(rs){if(!on)return;if(D.body&&Object.keys(D.body).some(function(k){return k.indexOf('__react')===0}))on=false;else q.push(rs)});
o.observe(D,{childList:true,subtree:true});
function put(){var b=D.body,shut=new w.WeakSet(),par=new w.WeakMap(),p=[],parts=w.$RC||w.$RS;
q.forEach(function(rs){rs.forEach(function(r){var x=r.nextSibling,late=!!x&&!(parts&&(x.nodeType===8||x.nodeName==='TEMPLATE'));if(r.previousSibling)shut.add(r.previousSibling);
if(!r.addedNodes.length)return;r.addedNodes.forEach(function(n){par.set(n,r.target)});
for(var t=r.target,i=0;t&&t!==b&&i<100;t=par.get(t)||t.parentNode,i++){if(t.nodeName==='HEAD'||t.nodeName==='HTML')return;if(!x&&shut.has(t))late=true}
if(late)r.addedNodes.forEach(function(n){if(p.length<20&&(r.target===b?n.nodeName==='DIV'&&x.nodeName==='DIV':n.nodeType!==8))p.push(n)})})});return p}
w.addEventListener('error',function(e){if(!/#4(18|19|23|25)\\b/.test(e.message||''))return;h.r=o.takeRecords();if(h.r.length){last=h.r;w.setTimeout(function(){last=[]},0)}else h.r=last;try{h.p=put()}catch(x){}if(!h.up)h.e.push({error:e.error||e.message,r:h.r});});
w.addEventListener('load',function(){w.setTimeout(function(){o.disconnect();on=false;q=[];},15000);});
w.setTimeout(function(){on=false;q=[];},60000);
}catch(e){}})(window);`;
