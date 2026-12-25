// REQ-1343: the few functions that older browsers do not have and the site or its libraries call. One missing function broke the whole
// booking page in Chrome 87 to 92. URLSearchParams.size came with Safari 17 and Chrome 113: before them the home page search, the
// filters and the Book button dropped the dates the person had picked. Runs before every other script (app/layout.tsx); a browser that has them keeps its own.
export const OLD_BROWSER_SCRIPT = `(function(){
function add(o,n,f){if(o&&!o[n])Object.defineProperty(o,n,{value:f,writable:true,configurable:true})}
add(Object,'hasOwn',function(o,k){return Object.prototype.hasOwnProperty.call(o,k)});
function at(i){i=Math.trunc(i)||0;return this[i<0?this.length+i:i]}
add(Array.prototype,'at',at);add(String.prototype,'at',at);
add(Array.prototype,'findLast',function(f,t){for(var i=this.length-1;i>=0;i--)if(f.call(t,this[i],i,this))return this[i]});
if(window.crypto&&crypto.getRandomValues)add(crypto,'randomUUID',function(){return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,function(c){return (c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16)})});
if(window.URLSearchParams&&!('size' in URLSearchParams.prototype))Object.defineProperty(URLSearchParams.prototype,'size',{get:function(){var n=0;this.forEach(function(){n++});return n},configurable:true});
if(window.AbortSignal)add(AbortSignal,'timeout',function(ms){var c=new AbortController();setTimeout(function(){c.abort()},ms);return c.signal});
})()`;
