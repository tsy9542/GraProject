// 書籤小工具：在使用者「自己的瀏覽器」裡讀取正在看的職缺頁，帶進面試練習室。
//
// 104 這類網站有機器人防護，伺服器端爬蟲會被擋；但使用者本來就能正常瀏覽頁面，
// 所以由使用者主動點書籤，把頁面上看得到的職缺文字帶過來，不需要繞過任何防護。
//
// 安全考量：
// - 優先讀 schema.org JobPosting（JSON-LD）；HTML 描述用 DOMParser 轉純文字，不會執行腳本或載入圖片
// - 沒有 JSON-LD 時讀 innerText，隱藏元素（display:none）的文字不會被帶入
// - 資料放在網址的 # 片段，不會送到任何伺服器的存取紀錄；匯入頁一律當純文字處理

const SOURCE = `(()=>{
const L=6000,P=new DOMParser(),H='script,style,template,noscript,[hidden],[aria-hidden=true],[style*="display:none" i],[style*="display: none" i],[style*="visibility:hidden" i],[style*="visibility: hidden" i]',
one=h=>{const b=P.parseFromString(String(h||''),'text/html').body;b.querySelectorAll(H).forEach(e=>e.remove());
b.querySelectorAll('p,li,br,div,h1,h2,h3,h4,tr').forEach(e=>e.append('\n'));return b.textContent||''},
txt=h=>{let s=one(h);if(/<[a-z]/i.test(s))s=one(s);return s.trim()};
const isJob=x=>x&&(x['@type']==='JobPosting'||(Array.isArray(x['@type'])&&x['@type'].includes('JobPosting')));
const find=x=>{if(!x||typeof x!=='object')return null;if(Array.isArray(x)){for(const i of x){const r=find(i);if(r)return r}return null}
return isJob(x)?x:find(x['@graph'])};
let t=document.title,c='',d='';
for(const s of document.querySelectorAll('script[type*="ld+json"]')){try{const p=find(JSON.parse(s.textContent));
if(p){t=txt(p.title)||t;const o=p.hiringOrganization;c=txt(o&&(o.name||o));
d=[p.description,p.responsibilities,p.qualifications,p.skills].map(txt).filter(Boolean).join('\\n\\n');break}}catch(e){}}
if(!d){const m=document.querySelector('main,article,[role=main]')||document.body;d=m.innerText}
const data={t:t.slice(0,200),c:c.slice(0,200),u:location.href.slice(0,500),d:d.slice(0,L)};
window.open(ORIGIN+'import#'+encodeURIComponent(JSON.stringify(data)),'_blank','noopener');
})()`

export function bookmarkletHref(origin: string) {
  const code = SOURCE.replace('ORIGIN', JSON.stringify(origin)).replace(/\n/g, '')
  return 'javascript:' + encodeURIComponent(code)
}

export interface ImportedJob { title: string; company: string; url: string; text: string }

/** 解析匯入頁網址片段。任何不符合格式的內容都回傳 null。 */
export function parseImport(hash: string): ImportedJob | null {
  if (!hash.startsWith('#') || hash.length > 40000) return null
  try {
    const raw = JSON.parse(decodeURIComponent(hash.slice(1)))
    if (!raw || typeof raw !== 'object') return null
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max)
    const url = str(raw.u, 500)
    const job = {
      title: str(raw.t, 200).trim(),
      company: str(raw.c, 200).trim(),
      url: /^https?:\/\//i.test(url) ? url : '',
      text: str(raw.d, 6000).trim(),
    }
    return job.text ? job : null
  } catch {
    return null
  }
}
