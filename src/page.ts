// Dashboard single-page UI. Pano (board) follows the Figma design (file n2lwr8kX1K5BJgzObljCHO, frame "Html → Body");
// Takım and Projeler are new screens built in the same tokens (checked with a design critique: contrast, minimum text size, empty states).
// Built with DOM APIs + textContent only (no innerHTML), so agent-written text can't inject markup.
// NOTE: keep this file free of backticks and dollar-brace sequences inside the HTML/JS below.
export const PAGE = /* html */ `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ajan Komuta Merkezi</title>
<style>
:root{--bg:#0d1117;--side:#11141a;--card:#161b22;--card2:#1c212b;--line:#21262d;--line2:#262c36;--line3:#30363d;--fg:#e6edf3;--fg2:#c9d1d9;--mut:#7d8590;--mut2:#8b949e;--ph:#7d8590;
 --ind:#818cf8;--ind2:#a5b4fc;--btn:#4f46e5;--grn:#34d399;--sky:#38bdf8;--amb:#fbbf24;--rose:#fb7185;
 --sans:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;--mono:"JetBrains Mono",ui-monospace,Consolas,"Cascadia Mono",monospace}
*{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:#30363d transparent}html,body{height:100%}
::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{background:#30363d;border-radius:99px}::-webkit-scrollbar-track{background:transparent}
body{margin:0;background:var(--bg);color:var(--fg2);font:12px/1.5 var(--sans);overflow:hidden}
img{display:block}
button,input,select,textarea{font:inherit;color:inherit}
.app{display:grid;grid-template-columns:240px minmax(0,1fr) 330px;height:100vh}
.app.noright{grid-template-columns:240px minmax(0,1fr)}.app.noright .right{display:none}
.cap{font:400 10px/15px var(--mono);letter-spacing:.5px;text-transform:uppercase;color:var(--mut)}

/* ---- left sidebar ---- */
.left{background:var(--side);border-right:1px solid var(--line);display:flex;flex-direction:column;justify-content:space-between;min-height:0;overflow:hidden}
.left .top{overflow:auto;min-height:0}
.brand{display:flex;gap:10px;align-items:center;padding:14px 14px 15px;border-bottom:1px solid var(--line)}
.logo{width:32px;height:32px;border-radius:8px;border:1px solid rgba(99,102,241,.3);background:linear-gradient(135deg,rgba(99,102,241,.2),rgba(168,85,247,.1));box-shadow:inset 0 2px 4px rgba(0,0,0,.05);display:flex;align-items:center;justify-content:center;flex:none}
.brand h1{margin:0;font:600 13px/16.25px var(--sans);letter-spacing:-.325px;color:#fff;white-space:nowrap}
.brand .sub{display:flex;gap:6px;align-items:center;padding-top:2px;font:400 10px/15px var(--mono);color:var(--mut)}
.dot{width:6px;height:6px;border-radius:99px;background:var(--mut);flex:none}.dot.g{background:var(--grn)}.dot.s{background:var(--sky)}.dot.a{background:var(--amb)}
.pick{padding:12px 12px 4px;display:flex;flex-direction:column;gap:4px}.pick .cap{padding:0 4px}
.pickbtn{position:relative;display:flex;align-items:center;justify-content:space-between;background:var(--card);border:1px solid var(--line3);border-radius:6px;padding:7px 11px}
.pickbtn .l{display:flex;gap:8px;align-items:center;min-width:0}.pickbtn .l i{width:8px;height:8px;border-radius:99px;background:var(--ind);flex:none}
.pickbtn .l span{font:500 12px/18px var(--sans);color:var(--fg2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pickbtn select{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}
.nav{padding:12px;display:flex;flex-direction:column;gap:4px}.nav .cap{padding:0 4px}
.link{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:6px;border:1px solid transparent;background:none;cursor:pointer;width:100%;text-align:left;font:500 13px/19.5px var(--sans);color:var(--mut2)}
.link:hover{background:rgba(255,255,255,.03)}
.link.on{background:rgba(99,102,241,.15);border-color:rgba(99,102,241,.3);color:var(--ind2);padding:10px 10px 9px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.link .ic{width:17px;display:flex;justify-content:center;flex:none}.link .n{margin-left:auto;background:var(--line);border-radius:4px;padding:2px 6px;font:500 10px/15px var(--mono);color:var(--mut2)}
.agw{padding:8px 12px 12px;display:flex;flex-direction:column;gap:6px}
.agw .h{display:flex;justify-content:space-between;align-items:center;padding:0 4px}.agw .h .on{display:flex;gap:4px;align-items:center;font:400 10px/15px var(--mono);color:var(--grn)}
.agrow{display:flex;justify-content:space-between;align-items:center;gap:8px;background:rgba(22,27,34,.7);border:1px solid var(--line);border-radius:6px;padding:7px 9px}
.agrow.off .nm,.agrow.off .md{color:var(--mut)}.agrow .nm{display:flex;gap:8px;align-items:center;min-width:0;font:500 11px/16.5px var(--sans);color:var(--fg2)}
.agrow .nm span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.agrow .md{font:400 10px/13.5px var(--mono);color:var(--mut2);max-width:84px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bot{border-top:1px solid var(--line);padding:13px 12px 12px;display:flex;flex-direction:column;gap:8px}
.conn{display:flex;justify-content:space-between;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:5px 9px}
.conn .l{display:flex;gap:6px;align-items:center;font:400 11px/16.5px var(--mono);color:var(--grn)}.conn.bad .l{color:var(--rose)}.conn .r{font:400 10px/15px var(--mono);color:var(--mut)}
.me{display:flex;gap:10px;align-items:center;padding:6px;border-radius:6px}
.me .av{width:32px;height:32px;border-radius:99px;border:1px solid var(--line3);overflow:hidden;flex:none}.me .av img{width:100%;height:100%;object-fit:cover}
.me .t{flex:1;min-width:0}.me .t b{display:block;font:600 12px/12px var(--sans);color:var(--fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.me .t span{display:block;padding-top:4px;font:400 10px/10px var(--mono);color:var(--mut)}
.gear{background:none;border:0;padding:4px;cursor:pointer;border-radius:4px}.gear:hover{background:rgba(255,255,255,.05)}

/* ---- center ---- */
.center{display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--bg)}
.hdr{height:75px;flex:none;background:var(--side);border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px;padding:0 20px;min-width:0}
.hdr .ttl{display:flex;gap:8px;align-items:center;flex:none}
.hdr h2{margin:0;font:600 15px/22.5px var(--sans);letter-spacing:-.375px;color:#fff}
.hdr .bar{font:400 12px/16px var(--mono);color:var(--mut);padding-left:8px}
.hdr .subt{font:400 12px/18px var(--sans);color:var(--mut2)}
.pills{display:flex;gap:12px;align-items:center;margin-left:auto;padding-left:12px;overflow:hidden;min-width:0}
.pill{display:flex;gap:8px;align-items:center;flex:none;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:5px 11px;white-space:nowrap}
.pill .k{font:400 11px/16.5px var(--sans);color:var(--mut2)}.pill .v{font:600 11px/16.5px var(--sans);color:#fff}
.chip{border-radius:4px;padding:2px 4px;font:400 10px/15px var(--mono)}
.chip.g{background:rgba(16,185,129,.1);color:var(--grn)}.chip.s{background:rgba(14,165,233,.1);color:var(--sky)}
.pill.warn .v{color:#fcd34d}.pill.rose{border-color:rgba(244,63,94,.3)}.pill.rose .v{color:var(--rose);font-weight:500}
.msgtoggle{flex:none;position:relative}
.pausebtn{flex:none;gap:6px;border-color:rgba(245,158,11,.45);color:#fcd34d;background:rgba(245,158,11,.08)}
.pausebtn:hover{border-color:rgba(245,158,11,.8)}
.pausebtn.on{border-color:rgba(16,185,129,.5);color:#6ee7b7;background:rgba(16,185,129,.1)}
.pausebar{display:none;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 20px;background:rgba(245,158,11,.1);border-bottom:1px solid rgba(245,158,11,.3);color:#fcd34d;font:600 12px/18px var(--sans)}
.pausebar .hint{font:400 11px/16.5px var(--sans);color:var(--fg2)}
.scroll{flex:1;min-height:0;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:14px}
.view{display:none;flex-direction:column;gap:14px;min-height:0;flex:1}.view.on{display:flex}

/* quick task bar */
.quick{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:11px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.05))}
.quick form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.quick .lbl{display:flex;gap:6px;align-items:center;padding-left:4px;font:600 11px/16.5px var(--mono);letter-spacing:.55px;text-transform:uppercase;color:var(--mut2);white-space:nowrap}
.inp,.sel{height:32px;background:var(--bg);border:1px solid var(--line3);border-radius:4px;padding:0 11px;font:400 12px/16px var(--sans);color:var(--fg2);min-width:0;outline:none}
.inp::placeholder,textarea::placeholder{color:var(--ph)}.inp:focus,.sel:focus,textarea:focus{border-color:rgba(99,102,241,.6)}
.sel{appearance:none;-webkit-appearance:none;font:400 11px/16px var(--mono);padding:0 30px 0 9px;background:var(--bg) url(/assets/chevron-down-form.svg) right 9px center/16.5px no-repeat}
.quick .t{flex:1.2 1 200px}.quick .d{flex:1 1 220px}.quick .sel{flex:0 0 160px}
.btn{display:inline-flex;gap:6px;align-items:center;justify-content:center;height:32px;padding:0 15px;border-radius:4px;border:1px solid var(--line3);background:var(--line);color:var(--fg2);font:500 12px/18px var(--sans);cursor:pointer;white-space:nowrap}
.btn:hover{border-color:rgba(99,102,241,.5)}.btn[disabled]{opacity:.5;cursor:not-allowed}
.btn.pri{background:var(--btn);border-color:rgba(99,102,241,.5);color:#fff;filter:drop-shadow(0 1px 1px rgba(0,0,0,.05))}.btn.pri:hover{background:#5b52f0}
.btn.sm{height:26px;padding:0 10px;font-size:11px}.btn.ok{background:rgba(5,150,105,.2);border-color:rgba(16,185,129,.4);color:#6ee7b7}
.btn.bad{background:rgba(244,63,94,.1);border-color:rgba(244,63,94,.3);color:var(--rose)}

/* board */
.board{display:flex;gap:12px;align-items:flex-start;overflow-x:auto;padding-bottom:8px;flex:1;min-height:0}
.col{flex:1 0 210px;min-width:210px;min-height:120px;background:var(--side);border:1px solid var(--line);border-radius:8px;padding:11px;display:flex;flex-direction:column;gap:8px}
.col.over{border-color:rgba(99,102,241,.6);background:#131722}
.colh{display:flex;justify-content:space-between;align-items:center;background:var(--card);border:1px solid var(--line2);border-radius:4px;padding:5px 7px}
.colh .l{display:flex;gap:8px;align-items:center;font:600 13px/19.5px var(--sans);color:var(--fg)}.colh .l i{width:8px;height:8px;border-radius:99px}
.colh .c{border-radius:4px;padding:2px 6px;font:500 11px/16.5px var(--mono)}
.cards{display:flex;flex-direction:column;gap:8px}
.card{background:var(--card);border:1px solid var(--line2);border-radius:6px;padding:11px;display:flex;flex-direction:column;gap:6px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.05));cursor:pointer}
.card:hover{border-color:rgba(99,102,241,.45)}.card.dragging{opacity:.4}
.card .r1{display:flex;justify-content:space-between;align-items:center}
.card .id{font:500 11px/16.5px var(--mono);color:var(--ind)}
.pr{border:1px solid;border-radius:4px;padding:3px 7px;font:400 10px/15px var(--mono)}
.pr.critical{background:rgba(244,63,94,.1);border-color:rgba(244,63,94,.3);color:var(--rose)}.pr.high{background:rgba(244,63,94,.1);border-color:rgba(244,63,94,.2);color:var(--rose)}
.pr.medium{background:rgba(14,165,233,.1);border-color:rgba(14,165,233,.2);color:var(--sky)}.pr.low{background:rgba(125,133,144,.1);border-color:rgba(125,133,144,.2);color:var(--mut2)}
.card h4{margin:0;font:500 12.5px/17.19px var(--sans);color:var(--fg);overflow-wrap:anywhere}
.tags{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.tag{background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:3px 7px;font:400 10px/15px var(--mono);color:var(--mut2)}
.tag.wait{border-color:rgba(245,158,11,.3);color:#fcd34d}
.lv{display:inline-flex;align-items:center;justify-content:center;border:1px solid;border-radius:4px;padding:2px 6px;font:500 10px/15px var(--mono);white-space:nowrap}
.prog{height:6px;background:var(--bg);border:1px solid var(--line);border-radius:99px;overflow:hidden;position:relative}
.prog b{position:absolute;top:0;bottom:0;width:40%;background:var(--sky);border-radius:99px;animation:slide 1.4s ease-in-out infinite}
@keyframes slide{0%{left:-40%}100%{left:100%}}
.note{padding-top:2px;font:400 11px/16.5px var(--sans);color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card.blocked{border-color:rgba(244,63,94,.3)}.card.blocked .id{color:var(--rose)}
.bnote{background:rgba(76,5,25,.2);border:1px solid rgba(244,63,94,.2);border-radius:4px;padding:10px 9px 9px;font:400 11px/15.13px var(--sans);color:#fda4af;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.foot{border-top:1px solid var(--line);padding-top:9px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.foot .a{display:flex;gap:6px;align-items:center;min-width:0;font:400 11px/16.5px var(--mono);color:var(--fg2)}.foot .a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.foot .o{font:400 10px/15px var(--sans);color:var(--mut);white-space:nowrap}
.av16{width:16px;height:16.75px;border-radius:99px;border:1px solid;display:flex;align-items:center;justify-content:center;font:600 9px/13.5px var(--mono);flex:none;padding-bottom:1px}
.acts{display:flex;gap:6px;padding-top:2px}
.acts .btn{height:auto;padding:5px 9px;font:500 11px/16.5px var(--sans);border-radius:4px}.acts .btn.ok{padding:5px 12.83px}
.card.done{background:rgba(22,27,34,.7);border-color:var(--line);padding:9px;gap:3.3px;cursor:pointer}
.card.done .id{font:400 10.5px/15.75px var(--mono);color:var(--grn)}.card.done h4{font:400 12px/16.5px var(--sans);color:var(--mut2);text-decoration:line-through}
.dchip{background:rgba(16,185,129,.1);border-radius:4px;padding:0 4px;font:400 10px/14.25px var(--mono);color:var(--grn)}
.card.done .foot{padding-top:5.7px}.card.done .foot .a{font:400 10px/15px var(--mono);color:var(--mut)}.card.done .foot .o{font-size:10px}
.drop{border:1px dashed var(--line3);border-radius:4px;padding:13px;display:flex;flex-direction:column;gap:4px;align-items:center;margin-top:4px;font:400 10px/15px var(--sans);color:var(--mut);text-align:center}
.empty{font:400 11px/16.5px var(--sans);color:var(--mut);padding:6px 2px}

/* ---- right sidebar ---- */
.right{background:var(--side);border-left:1px solid var(--line);display:flex;flex-direction:column;min-height:0}
.rh{display:flex;justify-content:space-between;align-items:center;padding:12px 14px 13px;border-bottom:1px solid var(--line);flex:none}
.rh .l{display:flex;gap:8px;align-items:center;font:600 13px/19.5px var(--sans);color:var(--fg)}
.live{display:flex;gap:6px;align-items:center;background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.2);border-radius:99px;padding:3px 9px;font:500 10px/15px var(--mono);color:var(--grn)}
.feed{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px;display:flex;flex-direction:column;gap:10px}
.msg{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:11px;display:flex;flex-direction:column;gap:4px;overflow-wrap:anywhere}
.msg .h{display:flex;justify-content:space-between;align-items:center;gap:6px}.msg .who{display:flex;gap:6px;align-items:center;min-width:0}
.msg .who b{font:600 11px/16.5px var(--mono)}.msg .who span{font:400 10px/15px var(--mono);color:var(--mut)}
.msg .to{border-radius:4px;padding:0 4px;font:400 10px/14.25px var(--mono);background:rgba(125,133,144,.12);color:var(--mut2);white-space:nowrap;max-width:90px;overflow:hidden;text-overflow:ellipsis}
.msg .b{font:400 12px/19.5px var(--sans);color:var(--fg2);white-space:pre-wrap}
.msg code{background:var(--bg);border:1px solid var(--line3);border-radius:4px;padding:1px 5px;font:400 11px/17.88px var(--mono)}
.msg.me{background:rgba(30,27,75,.4);border-color:rgba(99,102,241,.3)}.msg.me .who b{color:#c7d2fe}.msg.me .who span{color:rgba(165,180,252,.7)}.msg.me .b{color:var(--fg)}.msg.me code{color:#c7d2fe}
.compose{background:#141820;border-top:1px solid var(--line);padding:11px 10px 10px;display:flex;flex-direction:column;gap:8px;flex:none}
.compose .row{display:flex;gap:8px;align-items:center}.compose .row2{display:flex;gap:6px;align-items:center}
.compose .sel{flex:1;height:34px;background-color:#1c212b;border-radius:4px;font:400 11px/16px var(--mono)}
.compose .inp{flex:1;height:38px}.compose .btn{height:32px;padding:0 13px}
.mic{flex:none;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;border:1px solid var(--line);background:var(--card2);color:var(--fg);cursor:pointer;transition:border-color .15s,background-color .15s}
.mic[hidden]{display:none}.mic:hover{border-color:rgba(99,102,241,.6)}.mic:focus-visible{outline:2px solid #818cf8;outline-offset:2px}
.mic[aria-pressed="true"]{background:#7f1d1d;border-color:#f87171;color:#fecaca;animation:micpulse 1.2s ease-in-out infinite}
@keyframes micpulse{50%{box-shadow:0 0 0 4px rgba(248,113,113,.25)}}
@media (prefers-reduced-motion:reduce){.mic[aria-pressed="true"]{animation:none}}
.locks{background:var(--side);border-top:1px solid var(--line);max-height:220px;overflow:auto;padding:13px 12px 12px;display:flex;flex-direction:column;gap:8px;flex:none}
.locks .lh{display:flex;justify-content:space-between;align-items:center}.locks .lh .l{display:flex;gap:6px;align-items:center;font:600 12px/18px var(--sans);color:var(--fg)}
.badge{background:var(--line);border-radius:4px;padding:2px 6px;font:400 10px/15px var(--mono);color:var(--mut2)}
.lrow{display:flex;justify-content:space-between;align-items:center;gap:8px;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:7px 9px}
.lrow .l{display:flex;gap:6px;align-items:center;min-width:0;font:400 11px/16.5px var(--mono);color:var(--fg)}.lrow .l span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lrow .r{font:400 10px/15px var(--mono);color:var(--mut2);white-space:nowrap}
.nrow{display:flex;gap:6px;align-items:flex-start;background:rgba(22,27,34,.7);border:1px solid var(--line);border-radius:4px;padding:9px;cursor:pointer}
.nrow .tx{min-width:0;font:400 11px/13.75px var(--sans);color:var(--fg2);overflow-wrap:anywhere}.nrow .tm{padding-top:4px;font:400 10px/14.25px var(--mono);color:var(--mut)}
.nrow .tx .cl{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}

/* ---- Takım / Projeler / Beceriler (same tokens) ---- */
.box{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px}
.box>h3,.boxh h3{margin:0;font:600 13px/19.5px var(--sans);color:var(--fg)}
.boxh{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap}.boxh .sub{font:400 11px/16.5px var(--sans);color:var(--mut)}
.box form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.box .grow{flex:1 1 180px}
textarea{background:var(--bg);border:1px solid var(--line3);border-radius:4px;padding:8px 11px;font:400 12px/16px var(--sans);color:var(--fg2);min-height:70px;width:100%;outline:none;resize:vertical}
label.chk{display:flex;gap:6px;align-items:center;font:400 11px/16px var(--sans);color:var(--fg2)}label.chk input{accent-color:#4f46e5}
.twocol{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.tm-row{display:grid;grid-template-columns:44px minmax(90px,1fr) auto minmax(190px,1.2fr) auto;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.tm-row:first-of-type{border-top:0}
.lvbadge{width:36px;height:36px;border-radius:8px;border:1px solid;display:flex;align-items:center;justify-content:center;font:600 15px/1 var(--mono)}
.tm-row .nm b{display:block;font:600 12.5px/18px var(--sans);color:var(--fg)}.tm-row .nm span{font:400 11px/15px var(--sans);color:var(--mut)}
.seg{display:inline-flex;border:1px solid var(--line3);border-radius:4px;overflow:hidden}
.seg button{height:30px;padding:0 11px;background:var(--bg);border:0;color:var(--mut2);font:500 11px/16px var(--sans);cursor:pointer}
.seg button+button{border-left:1px solid var(--line3)}.seg button.on{background:rgba(99,102,241,.18);color:var(--ind2)}
.tm-row .use{font:400 10px/15px var(--mono);color:var(--mut2);white-space:nowrap}
.tgt{height:22px;min-width:24px;padding:0 7px;border-radius:4px;border:1px solid var(--line3);background:var(--bg);color:var(--mut2);font:500 10px/15px var(--mono);cursor:pointer}
.tgt:hover{border-color:rgba(99,102,241,.5)}.tgt.on{background:rgba(99,102,241,.2);border-color:rgba(99,102,241,.5);color:var(--ind2)}
.stepper{display:inline-flex;align-items:center;gap:8px}.stepper b{font:600 14px/1 var(--mono);color:#fff;min-width:18px;text-align:center}
.warnbox{border:1px solid rgba(244,63,94,.3);background:rgba(76,5,25,.15);border-radius:6px;padding:10px 12px}
.runrow{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:8px 10px;background:var(--card2);border:1px solid var(--line);border-radius:6px;margin-top:6px}
.runrow .tx{min-width:0;font:400 11px/16.5px var(--sans);color:var(--fg2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.runrow .tx b{font:500 11px/16.5px var(--mono);color:var(--fg)}
.runrow .el{font:400 10px/15px var(--mono);color:var(--mut2)}
.kind{border-radius:4px;padding:2px 6px;font:500 10px/15px var(--mono);border:1px solid}
.kind.plan{color:var(--ind2);border-color:rgba(99,102,241,.4);background:rgba(99,102,241,.12)}.kind.review{color:#fcd34d;border-color:rgba(245,158,11,.4);background:rgba(245,158,11,.1)}.kind.triage{color:#f0abfc;border-color:rgba(217,70,239,.4);background:rgba(217,70,239,.1)}.kind.chat{color:#86efac;border-color:rgba(34,197,94,.4);background:rgba(34,197,94,.1)}.kind.worker{color:var(--sky);border-color:rgba(14,165,233,.4);background:rgba(14,165,233,.1)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px}
.gcard{background:var(--card);border:1px solid var(--line2);border-radius:6px;padding:11px;display:flex;flex-direction:column;gap:6px}
.gcard h3{margin:0;display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:600 13px/19.5px var(--sans);color:var(--fg)}
.gcard .s{font:400 11px/16.5px var(--sans);color:var(--mut)}.gcard .s b{color:var(--fg2);font-weight:500}.gcard .err{font:400 11px/15px var(--sans);color:#fda4af;white-space:pre-wrap}
.gcard .row,.row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.bd{border:1px solid var(--line3);border-radius:99px;padding:0 8px;font:400 10px/16px var(--mono);color:var(--mut2);white-space:nowrap}.bd.ok{color:var(--grn);border-color:rgba(16,185,129,.4)}.bd.warn{color:#fcd34d;border-color:rgba(245,158,11,.4)}.bd.bad{color:var(--rose);border-color:rgba(244,63,94,.4)}
.chips{display:flex;gap:10px;flex-wrap:wrap;width:100%}
.proj{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px;display:flex;flex-direction:column;gap:12px}
.proj .ph{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}
.proj .ph h3{margin:0;font:600 14px/20px var(--sans);color:#fff;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.proj .ph .path{font:400 11px/16px var(--mono);color:var(--mut2);overflow-wrap:anywhere}
.proj .sec{font:600 11px/16px var(--sans);color:var(--fg);margin-bottom:6px}.proj .hint{font:400 11px/16.5px var(--sans);color:var(--mut)}
.drop2{border:1px dashed var(--line3);border-radius:6px;padding:16px;text-align:center;font:400 11px/16.5px var(--sans);color:var(--mut2);cursor:pointer;transition:border-color .15s,background .15s}
.drop2:hover,.drop2.over{border-color:rgba(99,102,241,.6);background:rgba(99,102,241,.06);color:var(--ind2)}
.frow{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 9px;background:var(--card2);border:1px solid var(--line);border-radius:4px;margin-top:6px;font:400 11px/16px var(--mono);color:var(--fg2)}
.frow span.n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stack{display:flex;height:8px;border-radius:99px;overflow:hidden;background:var(--bg);border:1px solid var(--line)}
.stack i{display:block;height:100%}
.hist{display:flex;gap:6px;align-items:flex-end;height:54px;max-width:420px}.hist div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:3px;font:400 10px/12px var(--mono);color:var(--mut2)}.hist div i{display:block;width:100%;border-radius:3px 3px 0 0;min-height:2px}
.legend{display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;font:400 10px/15px var(--mono);color:var(--mut2)}.legend span{display:inline-flex;gap:4px;align-items:center}.legend i{width:8px;height:8px;border-radius:99px;display:inline-block}
.spin{display:inline-block;width:10px;height:10px;border:2px solid rgba(165,180,252,.3);border-top-color:var(--ind2);border-radius:50%;animation:rot .8s linear infinite}@keyframes rot{to{transform:rotate(360deg)}}
pre{white-space:pre-wrap;word-break:break-word;margin:4px 0;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:8px;font:400 11px/16px var(--mono);max-height:260px;overflow:auto;color:var(--fg2)}
details>summary{cursor:pointer;font:400 11px/16.5px var(--mono);color:var(--mut2)}details{margin:4px 0}
dialog{background:var(--side);color:var(--fg2);border:1px solid var(--line3);border-radius:10px;padding:16px;width:min(860px,92vw);max-height:88vh;overflow:auto}
dialog::backdrop{background:rgba(0,0,0,.65)}
dialog h2{margin:0 0 6px;font:600 15px/22px var(--sans);color:#fff}dialog h3{margin:12px 0 6px;font:600 12px/18px var(--sans);color:var(--fg)}
dialog .meta{font:400 11px/16.5px var(--sans);color:var(--mut)}dialog .meta b{color:var(--fg2);font-weight:500}
dialog .acts{flex-wrap:wrap;margin-top:12px;align-items:center}dialog .acts .btn{height:28px;padding:0 10px;font-size:11px}
.md{font:400 12.5px/20px var(--sans);color:var(--fg2)}.md h1,.md h2,.md h3{margin:16px 0 6px;color:var(--fg);font-weight:600}.md h1{font-size:17px}.md h2{font-size:14.5px}.md h3{font-size:13px}
.md p{margin:6px 0}.md ul,.md ol{margin:6px 0;padding-left:20px}.md code{background:var(--bg);border:1px solid var(--line3);border-radius:4px;padding:0 5px;font:400 11px/18px var(--mono)}
.md table{border-collapse:collapse;width:100%;margin:8px 0;font-size:11.5px}.md th,.md td{border:1px solid var(--line3);padding:5px 8px;text-align:left;vertical-align:top}.md th{background:var(--card);color:var(--fg)}
.md pre{max-height:none}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:var(--card2);border:1px solid var(--line3);border-radius:6px;padding:8px 14px;font:500 12px/18px var(--sans);color:var(--fg);box-shadow:0 8px 24px rgba(0,0,0,.4);z-index:50;opacity:0;pointer-events:none;transition:opacity .2s}.toast.show{opacity:1}
.tm-row select.sel{width:100%}
@media(max-width:1100px){.app{grid-template-columns:200px minmax(0,1fr) 280px}.app.noright{grid-template-columns:200px minmax(0,1fr)}.tm-row{grid-template-columns:44px 1fr;row-gap:8px}}
@media(max-width:860px){body{overflow:auto}.app{display:block;height:auto}.right,.left{border:0}}
.cmdhints{display:none;border:1px solid var(--line);background:var(--card2);border-radius:4px;margin:0 0 6px;max-height:260px;overflow:auto}.cmdhints .sk b{color:#a5b4fc}.cmdhints div{padding:4px 8px;font:400 11px/16px var(--mono);cursor:pointer;color:var(--mut);display:flex;gap:10px}.cmdhints div:hover{background:rgba(99,102,241,.16)}.cmdhints b{color:var(--fg);font-weight:500;min-width:170px;flex:none}
.watch{display:flex;flex-direction:column;gap:10px;height:calc(100vh - 150px);min-height:480px}
.wbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.wgrid{flex:1;min-height:0;display:grid;grid-template-columns:minmax(320px,1fr) minmax(320px,1fr);gap:10px}.wgrid.one{grid-template-columns:1fr}
.wpane{background:var(--card);border:1px solid var(--line);border-radius:8px;display:flex;flex-direction:column;min-height:0;min-width:0;overflow:hidden}
.wpane .wh{padding:8px 12px;border-bottom:1px solid var(--line);font:600 12px/18px var(--sans);color:var(--fg);display:flex;justify-content:space-between;gap:8px;align-items:center}
.wfiles{max-height:34%;overflow:auto;border-bottom:1px solid var(--line);flex:none}
.wfile{display:flex;gap:8px;padding:4px 12px;font:400 11px/16px var(--mono);cursor:pointer;align-items:center;color:var(--fg2)}.wfile:hover{background:var(--card2)}.wfile.sel{background:rgba(99,102,241,.16)}
.wfile .st{width:14px;text-align:center;font-weight:700;flex:none}.wfile .st.M{color:#fcd34d}.wfile .st.A,.wfile .st.q{color:#34d399}.wfile .st.D{color:#fb7185}
.wfile .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wfile .pl{color:#34d399}.wfile .mi{color:#fb7185}
.wdiff{flex:1;min-height:0;overflow:auto;font:400 11px/16px var(--mono);white-space:pre;padding:6px 0;color:var(--fg2)}
.wdiff div{padding:0 12px;min-height:16px}.wdiff .add{background:rgba(16,185,129,.14);color:#6ee7b7}.wdiff .del{background:rgba(244,63,94,.14);color:#fda4af}.wdiff .hunk{color:#93c5fd;background:rgba(59,130,246,.1)}.wdiff .meta{color:var(--mut)}
.wframe{flex:1;min-height:0;border:0;width:100%;background:#fff}
@media(max-width:1100px){.wgrid{grid-template-columns:1fr}}
/* jury-fix: visible focus, 24px+ icon target, press feedback, skip link */
.pickbtn:focus-within{outline:2px solid #818cf8;outline-offset:2px}
.gear{min-width:28px;min-height:28px;display:inline-flex;align-items:center;justify-content:center}
.btn:focus-visible,.gear:focus-visible,.pwr:focus-visible,.acts .btn:focus-visible{outline:2px solid #818cf8;outline-offset:2px}
/* power toggle: shows the server is ON; hovering shows that a click turns it OFF */
.pwr{display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 4px 0 9px;flex:none;border-radius:99px;border:1px solid rgba(16,185,129,.4);background:rgba(5,150,105,.14);color:#6ee7b7;font:500 11px/16px var(--mono);letter-spacing:.06em;cursor:pointer;transition:background-color .15s,border-color .15s,color .15s}
.pwr-k{width:14px;height:14px;border-radius:99px;background:#6ee7b7;box-shadow:0 0 6px rgba(110,231,183,.55);transition:background-color .15s,box-shadow .15s}
.pwr-off{display:none}
.pwr:hover{background:rgba(244,63,94,.12);border-color:rgba(244,63,94,.45);color:#fda4af}
.pwr:hover .pwr-k{background:#fda4af;box-shadow:0 0 6px rgba(253,164,175,.55)}
.pwr:hover .pwr-on{display:none}.pwr:hover .pwr-off{display:inline}
.skip{position:absolute;left:8px;top:-48px;z-index:100;background:#1e1b4b;color:#fff;padding:8px 12px;border-radius:4px;font:500 12px/18px var(--sans);text-decoration:none}
.skip:focus{top:8px}
.btn{transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease,background-color .15s ease}
.btn:hover{transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,.35)}
.btn[disabled]:hover{transform:none;box-shadow:none}
.btn:active{transform:none;box-shadow:none}
.btn.ok:hover{background:rgba(5,150,105,.3)}
.btn.pri:hover{box-shadow:0 4px 14px rgba(99,102,241,.35)}
.cards .drop{font-size:11px;line-height:16.5px}
</style></head><body>
<a class="skip" href="#main">Panoya geç</a>
<div class="app" id="app">
 <aside class="left">
  <div class="top">
   <div class="brand"><div class="logo"><img src="/assets/logo.svg" alt="" width="18" height="17.25"></div>
    <div><h1>Ajan Komuta Merkezi</h1><div class="sub"><span class="dot g"></span><span id="ver">Hub</span></div></div></div>
   <div class="pick"><div class="cap">ÇALIŞMA ALANI</div>
    <div class="pickbtn"><div class="l"><i></i><span id="projName">Tüm projeler</span></div><img src="/assets/chevron-updown.svg" alt="" width="6" height="11.9"><select id="projPick" aria-label="Çalışma alanı"></select></div></div>
   <nav class="nav"><div class="cap">MENÜ</div><div id="navLinks" style="display:flex;flex-direction:column;gap:4px"></div></nav>
   <div class="agw"><div class="h"><span class="cap">TAKIM DURUMU</span><span class="on"><span class="dot g"></span>Canlı</span></div><div id="agList" style="display:flex;flex-direction:column;gap:4px"></div></div>
  </div>
  <div class="bot">
   <div class="conn" id="conn"><div class="l"><img src="/assets/wifi.svg" alt="" width="14" height="9.3"><span id="lat">—</span></div><div class="r" id="connTxt">Bağlantı OK</div></div>
   <div class="me"><div class="av"><img src="/assets/user-avatar.png" alt=""></div><div class="t"><b id="meName">—</b><span>Lead Operator</span></div><button class="pwr" id="gear" type="button" title="Sunucuyu kapat" aria-label="Sunucu" aria-pressed="true"><span class="pwr-on">ON</span><span class="pwr-off">OFF</span><span class="pwr-k"></span></button></div>
  </div>
 </aside>

 <main class="center" id="main" tabindex="-1">
  <header class="hdr">
   <div class="ttl"><h2 id="viewTitle">Görev Panosu</h2><span class="bar">|</span><span class="subt" id="subt">Canlı Senkronizasyon</span></div>
   <div class="pills" id="pills"></div>
   <button class="btn sm pausebtn" id="pauseBtn" title="Tüm otomatik işleri duraklat / devam ettir">⏸ Duraklat</button>
   <button class="btn sm msgtoggle" id="msgToggle" title="Mesaj akışını aç/kapat"><img src="/assets/chat.svg" alt="" width="14" height="14"><span id="msgToggleTxt">Mesajlar</span></button>
  </header>
  <div class="pausebar" id="pauseBar"></div>
  <div class="scroll">
   <section class="view on" id="v-board">
    <div class="quick"><form id="taskForm">
     <span class="lbl"><img src="/assets/quick-task.svg" alt="" width="16.5" height="15">HIZLI GÖREV:</span>
     <input class="inp t" name="title" placeholder="Yeni görev başlığı..." required maxlength="200">
     <input class="inp d" name="description" placeholder="Kısa görev açıklaması...">
     <select class="sel" name="level" id="levelSel" aria-label="Zorluk seviyesi"></select>
     <select class="sel" name="project" id="taskProjSel" aria-label="Proje"></select>
     <button class="btn pri"><img src="/assets/plus.svg" alt="" width="9.3" height="9.3">Görev ekle</button></form></div>
    <div class="board" id="board"></div>
   </section>

   <section class="view" id="v-projects">
    <div class="box"><div class="boxh"><h3>Yeni proje</h3><span class="sub">Bir proje klasörü ekleyin, gereksinimleri verin, üst ajan planı çıkarsın.</span></div>
     <form id="projForm"><input class="inp" name="name" placeholder="proje adı" required maxlength="60" style="width:200px">
      <input class="inp grow" name="path" placeholder="C:/Users/siz/projem" required maxlength="500"><button class="btn pri">Projeyi ekle</button></form></div>
    <div id="projList" style="display:flex;flex-direction:column;gap:14px"></div>
   </section>

   <section class="view" id="v-teams">
    <div class="box"><div class="boxh"><h3>Takımlar</h3><span class="sub">Backend, frontend gibi ayrı takımlar kurun: her takımın kendi projesi, becerileri ve talimatı olur. Takımlar sırayla ya da aynı anda çalışır; aralarındaki API sözleşmesini ve mesajlaşmayı ortak bir klasörden yürütürler.</span>
     <button class="btn pri" id="teamNew">Yeni takım</button></div></div>
    <div id="teamList" style="display:flex;flex-direction:column;gap:14px"></div>
   </section>

   <section class="view" id="v-live">
    <div class="watch">
     <div class="wbar">
      <select class="sel" id="watchSrc" style="min-width:260px;max-width:520px" aria-label="Kaynak"></select>
      <select class="sel" id="watchMode" style="width:210px" aria-label="Görünüm"><option value="both">Değişiklikler + önizleme</option><option value="changes">Yalnız değişiklikler</option><option value="preview">Yalnız önizleme</option></select>
      <label class="chk"><input type="checkbox" id="watchAuto" checked>değişince önizlemeyi yenile</label>
      <input class="inp" id="watchUrl" placeholder="veya bir adres: http://localhost:5173" style="flex:1;min-width:200px;max-width:340px">
      <button class="btn sm" id="watchOpen">Aç</button><button class="btn sm" id="watchReload">Yenile</button>
      <span class="empty" id="watchNote"></span>
     </div>
     <div class="wgrid" id="wgrid">
      <div class="wpane" id="wChanges"><div class="wh"><span>Değişiklikler</span><span class="empty" id="wSub"></span></div><div class="wfiles" id="wFiles"></div><div class="wdiff" id="wDiff"></div></div>
      <div class="wpane" id="wPreview"><div class="wh"><span>Önizleme</span><span class="empty" id="wUrl"></span></div><iframe class="wframe" id="watchFrame" title="Önizleme" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"></iframe></div>
     </div>
    </div>
   </section>

   <section class="view" id="v-team">
    <div class="twocol">
     <div class="box" id="mgrBox"></div>
     <div class="box" id="workBox"></div>
    </div>
    <div class="box"><div class="boxh"><h3>Zorluk → ajan</h3><span class="sub">Üst ajan her göreve 1–6 arası zorluk yazar; o seviyedeki işi burada seçtiğiniz model yapar. Değişiklikler anında kaydedilir.</span></div><div id="teamRows"></div></div>
    <div class="box"><div class="boxh"><h3>Canlı çalışmalar</h3><span class="sub" id="liveSub"></span></div><div id="liveRuns"></div></div>
    <details class="box" id="manualBox"><summary>Elle çalışan ajanlar (Antigravity IDE)</summary>
     <div style="margin-top:12px;display:flex;flex-direction:column;gap:12px">
      <form id="profForm">
       <input class="inp" name="name" placeholder="ajan adı (örn. orchestrator)" required maxlength="31" style="width:200px">
       <input class="inp" name="model" placeholder="IDE'de seçtiğiniz model adı" required maxlength="80" style="width:240px">
       <select class="sel" name="project" id="profProjSel" style="flex:0 0 160px"></select>
       <label class="chk"><input type="checkbox" name="enabled" checked>açık</label>
       <textarea name="extraInstructions" placeholder="Bu ajana özel talimat (isteğe bağlı)"></textarea>
       <button class="btn pri">Kaydet</button><button type="button" class="btn" id="profClear">Temizle</button>
       <span class="empty">Otomatik işçiler için profil gerekmez. Bu bölüm, IDE'de elle çalıştırdığınız ajanlar içindir.</span></form>
      <div class="grid" id="profList"></div>
     </div></details>
   </section>

   <section class="view" id="v-skills">
    <div class="box"><div class="boxh"><h3>Beceri kitaplığı</h3><span class="sub">Üst ajan göreve ilgili beceriyi atar; işçi yalnızca kendi görevine atanan (ve "tüm ajanlara uygula" işaretli) becerileri okur.</span></div>
     <form id="skillForm">
      <input class="inp" name="name" placeholder="beceri adı" required maxlength="60" style="width:200px">
      <input class="inp grow" name="description" placeholder="kısa açıklama (üst ajan buna bakarak seçer)" maxlength="600">
      <input type="file" id="skillFile" accept=".md,.txt,.json,.yaml,.yml,text/*">
      <label class="chk"><input type="checkbox" name="global">tüm ajanlara uygula (uzun becerilerde işaretlemeyin)</label>
      <textarea name="content" placeholder="İçerik (dosya seçerseniz buraya dolar; elle de yazabilirsiniz)" required></textarea>
      <button class="btn pri">Kaydet</button></form></div>
    <div class="row" style="justify-content:space-between"><input class="inp" id="skillSearch" placeholder="Becerilerde ara: ad, açıklama, kaynak…" style="width:min(420px,100%)"><button class="btn sm" id="skillSync" title="Claude Code'daki becerileri (Figma gibi eklentiler dahil) kütüphaneye ekler">Claude Code becerilerini eşitle</button><label class="chk"><input type="checkbox" id="skillApplied">yalnızca uygulananlar</label><span class="empty" id="skillCount"></span></div>
    <div class="grid" id="skillList"></div>
    <div class="row" style="justify-content:center"><button class="btn" id="skillMore" style="display:none">Daha fazla göster</button></div>
   </section>
  </div>
 </main>

 <aside class="right">
  <div class="rh"><div class="l"><img src="/assets/chat.svg" alt="" width="14.17" height="14.17">Mesaj Akışı</div><div class="live"><span class="dot g"></span>CANLI</div></div>
  <div class="feed" id="feed"></div>
  <form class="compose" id="msgForm">
   <div class="row"><span class="cap">ÜST AJANA YAZIYORSUNUZ</span><span class="empty">komut için / yazın (örn. /durum)</span></div>
   <div class="cmdhints" id="cmdHints"></div>
   <div class="row2"><input class="inp" name="text" placeholder="Üst ajana yazın veya / ile komut verin..." required maxlength="8000" autocomplete="off"><button class="mic" id="micBtn" type="button" hidden aria-label="Sesle yaz" aria-pressed="false" title="Sesle yaz"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/></svg></button><button class="btn pri">Gönder<img src="/assets/send.svg" alt="" width="10.3" height="8.7"></button></div>
  </form>
  <div class="locks" id="side"></div>
 </aside>
</div>
<dialog id="dlg"></dialog><dialog id="setupDlg"></dialog><dialog id="mdDlg"></dialog><dialog id="teamDlg"></dialog><div class="toast" id="toast"></div>
<script>
var STATUS=[['todo','Yapılacak','#94a3b8'],['in_progress','Devam','#38bdf8'],['review','İnceleme','#fbbf24'],['blocked','Engelli','#fb7185'],['done','Bitti','#34d399']];
var COLHEAD={todo:{bd:'#262c36',bg:'#21262d',fg:'#8b949e'},in_progress:{bd:'#262c36',bg:'rgba(14,165,233,.1)',fg:'#38bdf8'},review:{bd:'rgba(245,158,11,.3)',bg:'rgba(245,158,11,.1)',fg:'#fcd34d'},blocked:{bd:'rgba(244,63,94,.3)',bg:'rgba(244,63,94,.1)',fg:'#fb7185'},done:{bd:'rgba(16,185,129,.3)',bg:'rgba(16,185,129,.1)',fg:'#34d399'}};
var PRIO={critical:'Kritik',high:'Yüksek',medium:'Orta',low:'Düşük'};
var LVN={1:'Çok basit',2:'Basit',3:'Orta',4:'Zor',5:'Çok zor',6:'En zor'};
var LVD={1:'Yeniden adlandırma, tek satır, metin',2:'Küçük bir fonksiyon veya dosya',3:'Birkaç dosyalık normal özellik / hata',4:'Zor mantık, entegrasyon, hata ayıklama',5:'Mimari, eşzamanlılık, güvenlik, performans',6:'Açık uçlu tasarım, derin yeniden yapılandırma'};
var LVC={1:'#34d399',2:'#38bdf8',3:'#818cf8',4:'#a78bfa',5:'#fbbf24',6:'#fb7185'};
var DEF_AGY={1:'gemini-3.8-flash-low',2:'gemini-3.8-flash-medium',3:'gemini-4-hydrogen-high',4:'gemini-4-neon-high',5:'gemini-4-neon-xhigh',6:'gemini-4-neon-xhigh'};
var VIEWS=[['board','Pano','nav-pano.svg','Görev Panosu'],['live','Canlı','nav-pano.svg','Canlı değişiklikler ve önizleme'],['projects','Projeler','nav-projeler.svg','Projeler'],['teams','Takımlar','nav-ajanlar.svg','Takımlar'],['team','Modeller','nav-ajanlar.svg','Modeller ve zorluk seviyeleri'],['skills','Beceriler','nav-beceriler.svg','Beceriler']];
var PALETTE=[{dot:'#818cf8',tx:'#a5b4fc',bg:'rgba(99,102,241,.2)',bd:'rgba(99,102,241,.4)'},{dot:'#38bdf8',tx:'#7dd3fc',bg:'rgba(14,165,233,.2)',bd:'rgba(14,165,233,.4)'},{dot:'#34d399',tx:'#6ee7b7',bg:'rgba(16,185,129,.2)',bd:'rgba(16,185,129,.4)'},{dot:'#fbbf24',tx:'#fcd34d',bg:'rgba(245,158,11,.2)',bd:'rgba(245,158,11,.4)'},{dot:'#fb7185',tx:'#fda4af',bg:'rgba(244,63,94,.2)',bd:'rgba(244,63,94,.4)'},{dot:'#a78bfa',tx:'#c4b5fd',bg:'rgba(139,92,246,.2)',bd:'rgba(139,92,246,.4)'}];
var S=null,openTask=null,editing=null,last='',view='board',projFilter='',lat=null,dragId=null,MODELS={agy:[],all:[],claude:['haiku','sonnet','opus']},FILES={},briefDraft={},convDraft={},BT=String.fromCharCode(96);
function $(id){return document.getElementById(id)}
function el(tag,attrs){var e=document.createElement(tag);var a=attrs||{};for(var k in a){var v=a[k];if(v==null)continue;if(k==='class')e.className=v;else if(k==='style')e.setAttribute('style',v);else if(k.indexOf('on')===0)e.addEventListener(k.slice(2),v);else e.setAttribute(k,v)}
  for(var i=2;i<arguments.length;i++){add(e,arguments[i])}return e}
function add(e,c){if(c==null||c===false)return;if(Array.isArray(c)){c.forEach(function(x){add(e,x)})}else e.append(c.nodeType?c:document.createTextNode(String(c)))}
function fill(n){n.replaceChildren();for(var i=1;i<arguments.length;i++)add(n,arguments[i])}
function img(src,w,h,alt){return el('img',{src:'/assets/'+src,width:w,height:h,alt:alt||''})}
function toast(t){var x=$('toast');x.textContent=t;x.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(function(){x.classList.remove('show')},2200)}
async function api(path,body,quiet){var r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});var j=await r.json().catch(function(){return {}});if(!r.ok){alert(j.error||r.status);return null}await refresh(true);if(!quiet)toast('Kaydedildi');return j}
function hms(iso){return new Date(iso).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}
function hm(iso){return new Date(iso).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',hour12:false})}
function online(a){return S.now-Date.parse(a.lastSeen)<300000}
function who(n){return n===S.me?S.displayName:n}
function colorOf(n){var h=0;for(var i=0;i<n.length;i++)h=(h*31+n.charCodeAt(i))>>>0;return PALETTE[h%PALETTE.length]}
function tid(t){return '#TSK-'+String(t.id).padStart(3,'0')}
function prio(t){return t.priority||'medium'}
function mine(){return projFilter?S.tasks.filter(function(t){return t.project===projFilter}):S.tasks}
function avatar(n){var c=colorOf(n);return el('div',{class:'av16',style:'background:'+c.bg+';border-color:'+c.bd+';color:'+c.tx},n.charAt(0).toUpperCase())}
function lvChip(l){var c=LVC[l]||'#8b949e';return el('span',{class:'lv',style:'color:'+c+';border-color:'+c+'55;background:'+c+'1a',title:LVN[l]},'Sv '+l)}
function runsActive(){return S.runs.filter(function(r){return r.status==='running'&&S.running.indexOf(r.id)>=0})}
function fmtDur(ms){var s=Math.max(0,Math.floor(ms/1000)),m=Math.floor(s/60);return m+':'+String(s%60).padStart(2,'0')}

/* ---- navigation ---- */
function setView(v){view=v;VIEWS.forEach(function(x){$('v-'+x[0]).classList.toggle('on',x[0]===v)});var cur=VIEWS.filter(function(x){return x[0]===v})[0];$('viewTitle').textContent=cur[3];renderNav();if(v==='live')watchEnter();else watchStop()}
function renderNav(){
  var counts={live:S&&runsActive().filter(function(r){return r.kind==='worker'}).length?String(runsActive().filter(function(r){return r.kind==='worker'}).length):null,projects:S&&Object.keys(S.projects).length?String(Object.keys(S.projects).length):null,teams:S&&Object.keys(S.teams).length?String(Object.keys(S.teams).length):null,team:S?S.settings.manager.model:null};
  $('navLinks').replaceChildren.apply($('navLinks'),VIEWS.map(function(x){
    return el('button',{class:'link'+(x[0]===view?' on':''),onclick:function(){setView(x[0])}},el('span',{class:'ic'},img(x[2],x[0]==='board'?13.5:16.5,x[0]==='board'?13.5:14.25)),x[1],counts[x[0]]?el('span',{class:'n'},counts[x[0]]):null)}));
}

/* ---- pause ---- */
function renderPause(){
  var p=S.settings.paused,b=$('pauseBtn'),bar=$('pauseBar'),act=runsActive().length;
  b.className='btn sm pausebtn'+(p?' on':'');b.textContent=p?'▶ Devam et':'⏸ Duraklat';
  if(p){var todo=S.tasks.filter(function(t){return t.status==='todo'}).length;bar.style.display='flex';
    bar.replaceChildren(el('span',{},'⏸ Duraklatıldı'+(S.settings.pausedAt?' · '+hm(S.settings.pausedAt)+' saatinden beri':'')),el('span',{class:'hint'},todo+' görev bekliyor'+(act?' · '+act+' iş bitiyor, yenisi başlamaz':'')+' · Devam edince kaldığı yerden sürer.'))}
  else bar.style.display='none';
}

/* ---- header metrics ---- */
function pill(cls,icon,iw,ih,parts){return el('div',{class:'pill '+cls},img(icon,iw,ih),parts)}
function renderPills(){
  var ts=S.tasks,todo=ts.filter(function(t){return t.status==='todo'}).length,hour=ts.filter(function(t){return S.now-Date.parse(t.createdAt)<3600000}).length;
  var review=ts.filter(function(t){return t.status==='review'}).length,locks=Object.keys(S.locks).length;
  var busy=runsActive().filter(function(r){return r.kind==='worker'}).length;
  $('pills').replaceChildren(
    pill('','metric-queue.svg',11.25,11.25,[el('span',{class:'k'},'İş Kuyruğu:'),el('span',{class:'v'},todo+' Görev'),hour?el('span',{class:'chip g'},'+'+hour+' yeni'):null]),
    pill('','metric-load.svg',11.25,11.25,[el('span',{class:'k'},'Yük:'),el('span',{class:'v'},(S.settings.paused||S.settings.parallel===0)?'Duraklatıldı':busy+'/'+S.settings.parallel+' Meşgul'),el('span',{class:'chip s',id:'cpu'},Math.round(S.cpu)+'% CPU')]),
    pill('warn','metric-approval.svg',12.5,12.5,[el('span',{class:'k'},'Onay:'),el('span',{class:'v'},review+' İşlem')]),
    pill('rose','metric-locked.svg',13.75,11.875,[el('span',{class:'v'},locks+' Kilitli')]));
  $('subt').textContent=mine().length+' görev • Canlı Senkronizasyon';
}

/* ---- left sidebar ---- */
function agentNames(){var names=Object.keys(S.agents).filter(function(n){return n!==S.me&&S.agents[n].role!=='system'&&n!=='dispatcher'&&n!=='manager'});Object.keys(S.profiles).forEach(function(n){if(names.indexOf(n)<0)names.push(n)});return names}
function renderLeft(){
  $('ver').textContent='Hub v'+S.version;$('meName').textContent=S.displayName;
  var names=Object.keys(S.projects),sel=$('projPick');
  sel.replaceChildren.apply(sel,[el('option',{value:''},'Tüm projeler')].concat(names.map(function(n){return el('option',{value:n},n)})));
  if(projFilter&&names.indexOf(projFilter)<0)projFilter='';sel.value=projFilter;$('projName').textContent=projFilter||'Tüm projeler';
  var rows=[],act=runsActive(),mgr=act.filter(function(r){return r.kind!=='worker'})[0];
  rows.push(el('div',{class:'agrow'},el('div',{class:'nm'},el('span',{class:'dot '+(mgr?'a':'g')}),el('span',{},'Üst ajan')),el('div',{class:'md',title:'Claude '+S.settings.manager.model},mgr?(mgr.kind==='plan'?'planlıyor':'inceliyor'):'claude-'+S.settings.manager.model)));
  act.filter(function(r){return r.kind==='worker'}).forEach(function(r){rows.push(el('div',{class:'agrow'},el('div',{class:'nm'},el('span',{class:'dot s'}),el('span',{},'#'+r.taskId+' '+r.agent)),el('div',{class:'md',title:r.model},r.engine==='claude'?'claude':'agy')))});
  agentNames().forEach(function(n){var a=S.agents[n],p=S.profiles[n],on=a&&online(a);rows.push(el('div',{class:'agrow'+(on?'':' off')},el('div',{class:'nm'},el('span',{class:'dot'+(on?' g':'')}),el('span',{},n)),el('div',{class:'md',title:p?p.model:''},p?p.model:'IDE')))});
  if(!act.length)rows.push(el('div',{class:'empty'},'Şu an çalışan işçi yok.'));
  $('agList').replaceChildren.apply($('agList'),rows);
  renderNav();
}

function fillSel(sel,label,items){var cur=sel.value;sel.replaceChildren.apply(sel,[el('option',{value:''},label+': —')].concat(items.map(function(n){return el('option',{value:n},label+': '+n)})));sel.value=cur}
function fillLevel(sel){var cur=sel.value;sel.replaceChildren.apply(sel,[el('option',{value:''},'Seviye: otomatik')].concat([1,2,3,4,5,6].map(function(n){return el('option',{value:String(n)},'Seviye '+n+' · '+LVN[n])})));sel.value=cur}

/* ---- board ---- */
function waiting(t){var d=(t.dependsOn||[]).filter(function(id){var x=S.tasks.filter(function(y){return y.id===id})[0];return x&&x.status!=='done'});return d}
function card(t,st){
  var lg=t.log[t.log.length-1],running=S.runs.some(function(r){return r.taskId===t.id&&r.status==='running'&&S.running.indexOf(r.id)>=0});
  var attrs={class:'card'+(st==='done'?' done':'')+(st==='blocked'?' blocked':''),draggable:'true',
    onclick:function(){openTask=t.id;renderDialog();$('dlg').showModal()},
    ondragstart:function(e){dragId=t.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(t.id));e.currentTarget.classList.add('dragging')},
    ondragend:function(e){e.currentTarget.classList.remove('dragging');dragId=null}};
  var foot=el('div',{class:'foot'},t.assignee?el('div',{class:'a'},st==='done'?null:avatar(t.assignee),el('span',{},t.assignee)):el('div',{class:'a'},el('div',{class:'av16',style:'background:#21262d;border-color:#30363d;color:#7d8590'},'?'),el('span',{style:'color:#7d8590'},'Atanmamış')),el('div',{class:'o'},who(t.createdBy)));
  if(st==='done')return el('div',attrs,el('div',{class:'r1'},el('span',{class:'id'},tid(t)),el('span',{class:'dchip'},'Bitti')),el('h4',{},t.title),foot);
  var acts=st==='review'?el('div',{class:'acts'},
    el('button',{class:'btn ok',onclick:function(e){e.stopPropagation();api('/api/task/'+t.id,{status:'done',note:'Onaylandı'},true)}},img('check.svg',9.5,7),'Onayla'),
    el('button',{class:'btn',onclick:function(e){e.stopPropagation();var n=prompt('Düzeltme notu?');if(n)api('/api/task/'+t.id,{status:'todo',note:'Revize: '+n},true)}},img('undo.svg',9.3,8.75),'Geri gönder')):null;
  var noteLine=lg?lg.by+': '+lg.note.split(String.fromCharCode(10))[0]:null,wt=waiting(t);
  var tw=teamWaitFor(t);
  var tags=[t.team?el('span',{class:'tag',title:'Takım'},t.team):null,tw.length&&st==='todo'?el('span',{class:'tag wait',title:'Bu takımın başlaması için şu takımların işi bitmeli'},'takım bekliyor: '+tw.join(', ')):null,t.project?el('span',{class:'tag'},t.project):null,t.level?lvChip(t.level):null,t.skills&&t.skills.length?el('span',{class:'tag',title:t.skills.join(', ')},'beceri '+t.skills.length):null,wt.length&&st==='todo'?el('span',{class:'tag wait',title:'Bağımlı görevler bitince başlar'},'bekliyor: #'+wt.join(', #')):null];
  return el('div',attrs,
    el('div',{class:'r1'},el('span',{class:'id'},tid(t)),el('span',{class:'pr '+prio(t)},PRIO[prio(t)])),
    el('h4',{},t.title),
    t.project||t.level||t.team||wt.length||(t.skills&&t.skills.length)?el('div',{class:'tags'},tags):null,
    st==='in_progress'&&running?el('div',{class:'prog'},el('b')):null,st==='in_progress'&&running?el('button',{class:'btn sm',style:'margin-top:6px',onclick:function(e){e.stopPropagation();watchRunOf(t.id)}},'Canlı izle'):null,
    st==='blocked'&&lg?el('div',{class:'bnote'},'Son not: '+lg.note):(noteLine?el('div',{class:'note',title:lg.note},'Son not: '+noteLine):null),
    foot,acts);
}
function renderBoard(){
  var ts=mine();
  $('board').replaceChildren.apply($('board'),STATUS.map(function(s){
    var st=s[0],list=ts.filter(function(t){return t.status===st}),h=COLHEAD[st];
    var col=el('div',{class:'col','data-status':st,
      ondragover:function(e){if(dragId==null)return;e.preventDefault();e.currentTarget.classList.add('over')},
      ondragleave:function(e){e.currentTarget.classList.remove('over')},
      ondrop:function(e){e.preventDefault();e.currentTarget.classList.remove('over');var id=dragId;dragId=null;var t=S.tasks.filter(function(x){return x.id===id})[0];if(t&&t.status!==st)api('/api/task/'+id,{status:st,note:'Panoda taşındı: '+s[1]},true)}},
      el('div',{class:'colh',style:'border-color:'+h.bd},el('div',{class:'l'},el('i',{style:'background:'+s[2]}),s[1]),el('span',{class:'c',style:'background:'+h.bg+';color:'+h.fg},list.length)),
      el('div',{class:'cards'},list.length?list.map(function(t){return card(t,st)}):(st==='todo'?el('div',{class:'drop'},'Henüz görev yok. Hızlı görev ekleyin ya da Projeler sekmesinden bir proje planlatın.'):null)),
      st==='blocked'?el('div',{class:'drop'},img('dropzone.svg',12,15.75),'Yeni kilitli görev buraya düşer'):null);
    return col}));
}

/* ---- task dialog ---- */
function taskSkills(t){
  var sk=t.skills||[],kb=Math.round(sk.reduce(function(n,x){return n+((S.skills[x]&&S.skills[x].size)||0)},0)/1024);
  var inp=el('input',{class:'inp',list:'skillDl',placeholder:'Beceri ara ve seç…',style:'flex:1;min-width:220px'});
  function addIt(){var v=inp.value.trim();if(!v)return;if(!S.skills[v]){alert('Bilinmeyen beceri: '+v+'. Listeden seçin.');return}if(sk.indexOf(v)>=0){inp.value='';return}if(sk.length>=12){alert('Bir göreve en fazla 12 beceri atanır. Çok sayıda beceri için takım becerilerini kullanın.');return}api('/api/task/'+t.id,{skills:sk.concat([v])},true)}
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();addIt()}});
  var names=Object.keys(S.skills).sort();
  return el('div',null,el('h3',{},'Beceriler'),
    el('div',{class:'row',style:'margin-bottom:6px'},sk.length?sk.map(function(n){return el('span',{class:'bd ok',style:'cursor:pointer',title:'Kaldır',onclick:function(){api('/api/task/'+t.id,{skills:sk.filter(function(x){return x!==n})},true)}},n+' ×')}):el('span',{class:'empty'},'Atanmış beceri yok.')),
    el('div',{class:'row'},inp,el('button',{class:'btn sm',onclick:addIt},'Ekle'),el('datalist',{id:'skillDl'},names.map(function(n){return el('option',{value:n,label:(S.skills[n].description||'').slice(0,80)})}))),
    el('div',{class:'meta',style:'margin-top:6px'},'İşçi bu görevin becerilerini, takımının becerilerini ve "tüm ajanlara uygula" işaretlileri alır; en fazla 12. İlk ~12 KB istemin içine girer, kalanı işçiye liste olarak verilir ve gerekeni dosyadan okur.'));
}

/* dependencies: which tasks must be finished before this one starts */
function depsEditor(t){
  var cur=t.dependsOn||[];
  var others=S.tasks.filter(function(x){return x.id!==t.id});
  var inp=el('input',{class:'inp',list:'depDl',placeholder:'Görev no veya başlık seç…',style:'flex:1;min-width:220px'});
  function findTask(v){var m=String(v).match(/\\d+/);var id=m?Number(m[0]):NaN;return S.tasks.filter(function(x){return x.id===id})[0]}
  function save(list){api('/api/task/'+t.id,{dependsOn:list},true)}
  function addIt(){var x=findTask(inp.value);if(!x){alert('Görev bulunamadı. Listeden seçin.');return}if(x.id===t.id){alert('Bir görev kendine bağlı olamaz.');return}if(cur.indexOf(x.id)>=0){inp.value='';return}inp.value='';save(cur.concat([x.id]))}
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();addIt()}});
  return el('div',null,el('h3',{},'Bağımlılıklar'),
    el('div',{class:'row',style:'margin-bottom:6px'},cur.length?cur.map(function(id){var x=S.tasks.filter(function(y){return y.id===id})[0];var ok=!!x&&x.status==='done';return el('span',{class:'bd '+(ok?'ok':'warn'),style:'cursor:pointer',title:'Kaldır',onclick:function(){save(cur.filter(function(y){return y!==id}))}},'#'+id+(x?' '+x.title.slice(0,40):' (silinmiş)')+(ok?' ✓':'')+' ×')}):el('span',{class:'empty'},'Bağımlılık yok.')),
    el('div',{class:'row'},inp,el('button',{class:'btn sm',onclick:addIt},'Ekle'),el('datalist',{id:'depDl'},others.map(function(x){return el('option',{value:'#'+x.id+' '+x.title,label:x.status})}))),
    el('div',{class:'meta',style:'margin-top:6px'},'Bu görev, yeşil ✓ olmayan bağımlılıkları bitene kadar başlamaz. Bağımlılıklar döngü oluşturamaz.'));
}
var taskDraft=null;
function taskRunning(t){return S.runs.some(function(r){return r.taskId===t.id&&r.status==='running'&&S.running.indexOf(r.id)>=0})}
function draftSet(t,k,v){if(!taskRunning(t)){var b={};b[k]=v;api('/api/task/'+t.id,b,true);return}if(!taskDraft||taskDraft.id!==t.id)taskDraft={id:t.id};taskDraft[k]=v;renderDialog()}
function renderDialog(){
  var d=$('dlg');if(openTask==null)return;
  var t=S.tasks.filter(function(x){return x.id===openTask})[0];
  if(taskDraft&&taskDraft.id!==openTask)taskDraft=null;
  var dr=taskDraft;
  if(!t){d.replaceChildren(el('p',{},'Görev bulunamadı.'),el('button',{class:'btn',onclick:function(){d.close()}},'Kapat'));return}
  var runs=S.runs.filter(function(r){return r.taskId===t.id&&r.kind!=='plan'}).reverse();
  var noteIn=el('input',{class:'inp',style:'flex:1;min-width:180px',placeholder:'Not ekle…'});
  var pri=el('select',{class:'sel',style:'width:140px',onchange:function(e){api('/api/task/'+t.id,{priority:e.target.value},true)}},Object.keys(PRIO).map(function(k){return el('option',{value:k},'Öncelik: '+PRIO[k])}));pri.value=prio(t);
  var lvl=el('select',{class:'sel',style:'width:190px',onchange:function(e){draftSet(t,'level',e.target.value)}},[el('option',{value:''},'Seviye: otomatik (3)')].concat([1,2,3,4,5,6].map(function(n){return el('option',{value:String(n)},'Seviye '+n+' · '+LVN[n])})));lvl.value=dr&&dr.level!==undefined?dr.level:(t.level?String(t.level):'');
  var mdl=el('select',{class:'sel',style:'width:250px',onchange:function(e){draftSet(t,'model',e.target.value)}},[el('option',{value:''},'Model: seviyeye göre')].concat((MODELS.all||[]).map(function(m){return el('option',{value:m.id},m.name)})));mdl.value=dr&&dr.model!==undefined?dr.model:(t.model||'');
  var live=taskRunning(t),dirty=!!dr&&(dr.level!==undefined||dr.model!==undefined);
  var applyBtn=dirty?el('button',{class:'btn pri',onclick:function(){var b={status:'todo',note:'Seviye/model değiştirildi; çalışma durduruldu, yeni ayarla yeniden başlatılıyor.'};if(dr.level!==undefined)b.level=dr.level;if(dr.model!==undefined)b.model=dr.model;taskDraft=null;api('/api/task/'+t.id,b,true).then(function(r){if(r)toast(S.settings.paused?'Kaydedildi; duraklatılmış, Devam et ile başlar':'Kaydedildi; yeni ayarla başlıyor')})}},'Kaydet ve hemen uygula'):null;
  var cancelBtn=dirty?el('button',{class:'btn',onclick:function(){taskDraft=null;renderDialog()}},'Vazgeç'):null;
  var liveHint=live?el('div',{class:'meta',style:'margin:6px 0;color:#fcd34d'},dirty?'Değişiklik henüz uygulanmadı: "Kaydet ve hemen uygula" çalışan ajanı durdurur ve görevi yeni ayarla baştan başlatır.':'Bu görev şu an çalışıyor. Seviye veya modeli değiştirirseniz Kaydet ile hemen yeni ayarla yeniden başlar.'):null;
  var tmSel=el('select',{class:'sel',style:'width:170px',onchange:function(e){api('/api/task/'+t.id,{team:e.target.value},true)}},[el('option',{value:''},'Takım: —')].concat(Object.keys(S.teams).map(function(n){return el('option',{value:n},'Takım: '+n)})));tmSel.value=t.team||'';
  var stName=STATUS.filter(function(s){return s[0]===t.status})[0][1],wt=waiting(t);
  fill(d,
    el('h2',{},tid(t)+' '+t.title),
    el('div',{class:'meta'},'Durum: ',el('b',{},stName),' · Atanan: ',el('b',{},t.assignee||'—'),' · Proje: ',el('b',{},t.project||'—'),' · Takım: ',el('b',{},t.team||'—'),' · Oluşturan: ',el('b',{},who(t.createdBy)),t.dependsOn&&t.dependsOn.length?[' · Bağımlı: ',el('b',{},'#'+t.dependsOn.join(', #')),wt.length?' (bekliyor)':' (hazır)']:null),
    t.description?el('pre',{},t.description):null,
    taskSkills(t),
    depsEditor(t),
    liveHint,live?el('button',{class:'btn sm',onclick:function(){$('dlg').close();watchRunOf(t.id)}},'Canlı izle'):null,
    el('h3',{},'Geçmiş'),
    t.log.length?t.log.map(function(l){return el('div',{class:'msg',style:'margin-bottom:6px'},el('div',{class:'h'},el('div',{class:'who'},el('b',{style:'color:'+colorOf(l.by).tx},who(l.by)),el('span',{},hms(l.at)))),el('div',{class:'b'},l.note))}):el('div',{class:'empty'},'Kayıt yok.'),
    runs.length?el('h3',{},'Ajan çalıştırmaları'):null,
    runs.map(function(r){return el('details',{open:r.status==='running'?'':null},el('summary',{},'Çalıştırma #'+r.id+' · '+r.agent+' · '+r.model+' · '+r.status+(r.branch?' · dal '+r.branch:'')),el('div',{class:'meta'},'Klasör: '+r.workdir),el('pre',{},r.output||'(henüz çıktı yok)'))}),
    el('div',{class:'acts'},noteIn,pri,lvl,mdl,applyBtn,cancelBtn,tmSel,
      el('button',{class:'btn',onclick:function(){if(noteIn.value.trim())api('/api/task/'+t.id,{note:noteIn.value})}},'Notu kaydet'),
      el('button',{class:'btn ok',onclick:function(){api('/api/task/'+t.id,{status:'done',note:'Onaylandı'},true)}},'Onayla (bitti)'),
      el('button',{class:'btn',onclick:function(){api('/api/task/'+t.id,{status:'todo',note:'Yeniden açıldı'},true)}},'Yeniden aç'),
      el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));
}

/* ---- right sidebar ---- */
function msgBody(text){var parts=text.split(BT),out=[];parts.forEach(function(p,i){if(i%2===1&&i<parts.length-1)out.push(el('code',{},p));else out.push(i%2===1?BT+p:p)});return out}
function renderRight(){
  var feed=$('feed'),atBottom=feed.scrollTop+feed.clientHeight>=feed.scrollHeight-40;
  feed.replaceChildren.apply(feed,S.messages.length?S.messages.slice(-200).map(function(m){
    var mineMsg=m.from===S.me,c=colorOf(m.from);
    return el('div',{class:'msg'+(mineMsg?' me':'')},
      el('div',{class:'h'},el('div',{class:'who'},mineMsg?null:el('span',{class:'dot',style:'background:'+c.dot}),el('b',{style:mineMsg?null:'color:'+c.tx},mineMsg?'Siz (Operatör)':m.from),el('span',{},hms(m.at))),el('span',{class:'to'},'→ '+who(m.to))),
      el('div',{class:'b'},msgBody(m.text)))}):[el('div',{class:'empty'},'Henüz mesaj yok. Üst ajan plan ve inceleme sonuçlarını buraya yazar.')]);
  if(atBottom)feed.scrollTop=feed.scrollHeight;
  var locks=Object.entries(S.locks),notes=Object.entries(S.notes);
  $('side').replaceChildren(
    el('div',{class:'lh'},el('div',{class:'l'},img('locks-header.svg',11.875,13.75),'Kilitler ve Notlar'),el('span',{class:'badge'},locks.length+' Aktif')),
    el('div',{style:'display:flex;flex-direction:column;gap:6px'},
      locks.map(function(e){return el('div',{class:'lrow',title:e[1].reason||''},el('div',{class:'l'},img('lock-file.svg',8.667,11.375),el('span',{},e[0])),el('div',{class:'r'},e[1].owner))}),
      notes.map(function(e){var n=e[1];return el('div',{class:'nrow',title:'Notu aç',onclick:function(){var d=$('setupDlg');d.replaceChildren(el('h2',{},e[0]),el('div',{class:'meta'},n.updatedBy+' · '+new Date(n.updatedAt).toLocaleString('tr-TR')),el('pre',{},n.content),el('div',{class:'acts'},el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));d.showModal()}},img('pin.svg',6.5,12.833),el('div',{class:'tx'},el('div',{class:'cl'},n.content),el('div',{class:'tm'},e[0]+' · '+n.updatedBy+' · '+hm(n.updatedAt))))}),
      !locks.length&&!notes.length?el('div',{class:'empty'},'Aktif kilit veya not yok.'):null));
}

/* ---- Takım ---- */
function claudeLbl(a){var m=/^([a-z]+)(?:-(low|medium|high|xhigh|max))?$/.exec(a)||[a,a];var E={low:'Low',medium:'Medium',high:'High',xhigh:'XHigh',max:'Max'};return 'Claude '+m[1].charAt(0).toUpperCase()+m[1].slice(1)+(m[2]?' ('+E[m[2]]+')':'')}
var DEF_CLAUDE={1:'haiku-low',2:'haiku-medium',3:'sonnet-medium',4:'sonnet-high',5:'opus-high',6:'opus-xhigh'};
function defaultModel(engine,lv){if(engine==='claude')return DEF_CLAUDE[lv]||'sonnet';var want=DEF_AGY[lv];return MODELS.agy.some(function(m){return m.id===want})||!MODELS.agy.length?want:MODELS.agy[0].id}
function save(patch){return api('/api/settings',patch).then(function(j){if(j&&j.warning)alert(j.warning);return j})}
function toggleRow(label,hint,checked,onchange,danger){var cb=el('input',{type:'checkbox',onchange:function(e){onchange(e.target.checked,e.target)}});cb.checked=checked;return el('div',{class:danger?'warnbox':'',style:'margin-top:10px'},el('label',{class:'chk'},cb,label),hint?el('div',{class:'hint',style:'margin:4px 0 0 22px;font:400 11px/16.5px var(--sans);color:var(--mut)'},hint):null)}
function langRow(cur){
  var seg=el('div',{class:'seg'},[['tr','Türkçe'],['en','English']].map(function(o){return el('button',{type:'button',class:cur===o[0]?'on':'',onclick:function(){if(cur!==o[0])save({language:o[0]})}},o[1])}));
  return el('div',{style:'margin-top:12px'},el('b',{style:'color:var(--fg);font:600 12px/18px var(--sans)'},'Çalışma dili'),el('div',{style:'margin-top:6px'},seg),el('div',{class:'hint',style:'margin-top:6px;font:400 11px/16.5px var(--sans);color:var(--mut)'},'Yol haritası, görev metinleri, notlar ve raporlar bu dilde yazılır. Dosya/sınıf adları için ayrıca proje kurallarına yazın (örn. İngilizce adlandırma).'));
}
function sbxRow(list,perm){
  var NLc=String.fromCharCode(10);
  var ta=el('textarea',{style:'width:100%;min-height:80px',placeholder:'Her satıra bir kural, örn. read_url(github.com) veya write_file(D:/onbellek)'});
  ta.value=(list||[]).join(NLc);
  var hint=function(t){return el('div',{class:'hint',style:'margin-top:6px;font:400 11px/16.5px var(--sans);color:var(--mut)'},t)};
  return el('div',{style:'margin-top:12px'},el('b',{style:'color:var(--fg);font:600 12px/18px var(--sans)'},'Korumalı alan ek izinleri'),
    hint('Korumalı alanda ağ kapalıdır ve kullanıcı klasörleri gizlidir. Hazır olarak açık olanlar: NuGet, npm, PyPI, Go ve Cargo adresleri; .nuget, .dotnet, .templateengine ve npm önbelleği. Başka bir şey gerekirse buraya ekleyin: read_url(adres), read_file(yol), write_file(yol), command(komut).'),
    el('div',{style:'margin-top:6px'},ta),
    el('div',{style:'margin-top:6px'},el('button',{class:'btn sm',onclick:function(){save({sandboxAllow:ta.value.split(NLc).map(function(x){return x.trim()}).filter(Boolean)})}},'Kuralları kaydet')),
    perm!=='sandbox'?hint('Şu an izin modu Korumalı alan değil; bu kurallar yalnızca Korumalı alanda kullanılır.'):null);
}
function cmdRow(list){
  var inp=el('input',{class:'inp',style:'width:100%',value:(list||[]).join(', '),onchange:function(e){save({managerCommands:e.target.value.split(/[, ]+/).filter(Boolean)})}});
  return el('div',{style:'margin-top:12px'},el('b',{style:'color:var(--fg);font:600 12px/18px var(--sans)'},'Üst ajanın çalıştırabileceği komutlar'),el('div',{style:'margin-top:6px'},inp),el('div',{class:'hint',style:'margin-top:6px;font:400 11px/16.5px var(--sans);color:var(--mut)'},'İnceleme sırasında derleme/test çalıştırmak için (virgülle ayırın). Bu programlar projenizin kodunu çalıştırabilir; yalnızca güvendiklerinizi bırakın.'));
}
function permRow(cur){
  var opts=[['edits','Yalnız düzenleme','Dosya düzenler; komut çalıştıramaz (npm, test gibi komutlar reddedilir ve görev engellenir).'],['sandbox','Korumalı alan (önerilen)','Komutlar işletim sistemi kısıtlamalı bir alanda çalışır (agy --sandbox).'],['full','Tam izin','Her komutu sormadan çalıştırır. Tehlikeli: yalnızca güvendiğiniz projelerde.']];
  var seg=el('div',{class:'seg',style:'flex-wrap:wrap'},opts.map(function(o){return el('button',{type:'button',class:cur===o[0]?'on':'',onclick:function(){if(cur===o[0])return;if(o[0]==='full'&&!confirm('Dikkat: tam izinde işçi ajanlar bilgisayarınızda istedikleri komutu çalıştırabilir. Yalnızca güvendiğiniz, git worktree kullanan projelerde açın. Devam edilsin mi?'))return;save({permission:o[0]})}},o[1])}));
  var d=opts.filter(function(o){return o[0]===cur})[0]||opts[1];
  return el('div',{class:cur==='full'?'warnbox':'',style:'margin-top:12px'},el('b',{style:'color:var(--fg);font:600 12px/18px var(--sans)'},'İzin modu'),el('div',{style:'margin-top:6px'},seg),el('div',{class:'hint',style:'margin-top:6px;font:400 11px/16.5px var(--sans);color:var(--mut)'},d[2]+' Claude işçileri tam izin dışında yalnızca dosya düzenler.'));
}
function renderTeam(){
  var st=S.settings;
  // manager
  var mm=el('select',{class:'sel',style:'width:230px',onchange:function(e){save({manager:{model:e.target.value}})}},MODELS.claude.map(function(a){return el('option',{value:a},claudeLbl(a))}));mm.value=st.manager.model;
  $('mgrBox').replaceChildren(
    el('div',{class:'boxh'},el('h3',{},'Üst ajan (planlayıcı ve denetçi)'),el('span',{class:'bd '+(S.managerBusy?'warn':'ok')},S.managerBusy?'çalışıyor':'boşta')),
    el('div',{class:'row'},mm),
    el('div',{class:'hint',style:'margin-top:8px;font:400 11px/16.5px var(--sans);color:var(--mut)'},'Projeyi okur, yol haritasını yazar, görevleri 1–6 zorlukla açar ve biten işleri inceler. Claude kullanım hakkınızdan harcar.'),
    toggleRow('Biten işleri otomatik incele','Görevler "İnceleme"ye düşünce üst ajan kendiliğinden bakar (en fazla 2 deneme).',st.autoReview,function(v){save({autoReview:v})}));
  // work
  var par=el('div',{class:'stepper'},el('button',{class:'btn sm',disabled:st.parallel<=0?'':null,onclick:function(){save({parallel:st.parallel-1})}},'−'),el('b',{},st.parallel===0?'Dur':st.parallel),el('button',{class:'btn sm',disabled:st.parallel>=6?'':null,onclick:function(){save({parallel:st.parallel+1})}},'+'));
  $('workBox').replaceChildren(
    el('div',{class:'boxh'},el('h3',{},'Çalışma ayarları')),
    el('div',{class:'row',style:'justify-content:space-between'},el('div',null,el('b',{style:'color:var(--fg);font:600 12px/18px var(--sans)'},'Paralel işçi'),el('div',{class:'hint',style:'font:400 11px/16.5px var(--sans);color:var(--mut)'},'Aynı anda en fazla kaç görev çalışsın (0 = duraklat)')),par),
    toggleRow('Git projelerinde her görev ayrı dalda çalışsın','Ajan ana klasöre değil kendi worktree/dalına yazar; üst ajan onaylayınca birleştirir. Önerilir.',st.worktrees,function(v){save({worktrees:v})}),
    toggleRow('Context7: güncel kütüphane dokümanları','Tüm ajanlara (işçiler ve üst ajan) Context7 aracını verir: kütüphane ve API bilgisini hafızadan değil güncel dokümandan alırlar. Sorgular (kütüphane adı ve soru metni) internet üzerinden Context7 servisine gönderilir; ücretsiz kullanımda oran sınırı vardır.',st.context7,function(v){save({context7:v})}),
    toggleRow('Figma: üst ajan Figma araçlarını kullanabilsin','Üst ajana yalnızca Figma MCP sunucusunu verir (başka hiçbir MCP açılmaz) ve Claude Code içindeki mevcut Figma girişinizi kullanır. Figma araçları hesabınızdaki dosyaları değiştirebilir (örn. use_figma); yalnızca güvendiğiniz işlerde açın. İşçi ajanlara verilmez.',st.managerFigma,function(v){save({managerFigma:v})}),
    permRow(st.permission),sbxRow(st.sandboxAllow,st.permission),langRow(st.language),cmdRow(st.managerCommands));
  // team rows
  var rows=[1,2,3,4,5,6].map(function(lv){
    var slot=st.team[String(lv)]||{engine:'agy',model:DEF_AGY[lv]},c=LVC[lv];
    var nSk=Object.values(S.skills).filter(function(k){return (k.levels||[]).indexOf(lv)>=0}).length;
    var ts=S.tasks.filter(function(t){return (t.level||3)===lv}),open=ts.filter(function(t){return t.status!=='done'}).length;
    var seg=el('div',{class:'seg'},['agy','claude'].map(function(e){return el('button',{type:'button',class:slot.engine===e?'on':'',onclick:function(){if(slot.engine!==e){var o={};o[String(lv)]={engine:e,model:defaultModel(e,lv)};save({team:o})}}},e==='agy'?'Antigravity':'Claude')}));
    var opts=slot.engine==='claude'?MODELS.claude.map(function(a){return el('option',{value:a},claudeLbl(a))}):MODELS.agy.map(function(m){return el('option',{value:m.id},m.name)});
    if(slot.engine==='agy'&&!MODELS.agy.some(function(m){return m.id===slot.model}))opts.push(el('option',{value:slot.model},slot.model));
    var ms=el('select',{class:'sel',onchange:function(e){var o={};o[String(lv)]={engine:slot.engine,model:e.target.value};save({team:o})}},opts);ms.value=slot.model;
    return el('div',{class:'tm-row'},el('div',{class:'lvbadge',style:'color:'+c+';border-color:'+c+'66;background:'+c+'1a'},lv),
      el('div',{class:'nm'},el('b',{},LVN[lv]),el('span',{},LVD[lv])),seg,ms,el('div',{class:'use',title:'Bu seviyedeki görevler'},open+' açık / '+ts.length+' toplam',el('div',null,el('button',{type:'button',class:'btn sm',style:'margin-top:4px',title:'Bu seviyedeki işçilerin her görevde okuyacağı beceriler',onclick:function(){openLevelSkills(lv)}},'Beceri ('+nSk+')'))));
  });
  if(!MODELS.agy.length)rows.unshift(el('div',{class:'warnbox',style:'margin-bottom:8px'},'Antigravity model listesi alınamadı: agy kurulu ve giriş yapılmış mı? Terminalde agy models deneyin. Claude modelleri yine seçilebilir.'));
  $('teamRows').replaceChildren.apply($('teamRows'),rows);
  renderLive();
  renderProfiles();
}
function openLevelSkills(lv){
  var d=$('setupDlg'),q='',info=el('div',{class:'meta',style:'margin:6px 0'}),list=el('div',{style:'max-height:48vh;overflow:auto;display:flex;flex-direction:column;gap:4px'}),inp=el('input',{class:'inp',placeholder:'Becerilerde ara…',style:'width:100%'});
  function draw(){
    var all=Object.values(S.skills).sort(function(a,b){return a.name<b.name?-1:1}),words=q.toLowerCase().split(' ').filter(Boolean);
    var shown=all.filter(function(k){var hay=(k.name+' '+(k.description||'')+' '+(k.source||'')).toLowerCase();return words.every(function(w){return hay.indexOf(w)>=0})}).slice(0,80);
    var applied=all.filter(function(k){return (k.levels||[]).indexOf(lv)>=0}),globals=all.filter(function(k){return k.global}),kb=Math.round((applied.concat(globals).reduce(function(n,k){return n+(k.size||0)},0))/1024);
    info.textContent='Seviye '+lv+' ('+LVN[lv]+') işçileri her görevde şunları okur: '+applied.length+' bu seviyeye atanmış + '+globals.length+' tüm ajanlara uygulanan = '+kb+' KB. Görev becerileriyle birlikte istem sınırı yaklaşık 14 KB.'+(kb>14?' ⚠ Sınırı aşıyor; fazlası kırpılır.':'');
    list.replaceChildren.apply(list,shown.length?shown.map(function(k){
      var cb=el('input',{type:'checkbox',onchange:function(e){var cur=k.levels||[],nxt=e.target.checked?cur.concat([lv]).sort():cur.filter(function(x){return x!==lv});api('/api/skill/targets',{name:k.name,global:k.global,manager:!!k.manager,levels:nxt},true).then(draw)}});cb.checked=(k.levels||[]).indexOf(lv)>=0;
      return el('label',{class:'chk',style:'padding:6px 8px;background:var(--card2);border:1px solid var(--line);border-radius:4px;align-items:flex-start'},cb,el('span',{style:'min-width:0'},el('b',{style:'color:var(--fg);font-weight:600'},k.name+' '),el('span',{class:'bd'},Math.max(1,Math.round((k.size||0)/1024))+' KB'),el('div',{class:'hint',style:'font:400 11px/16px var(--sans);color:var(--mut)'},(k.description||'').slice(0,140))))}):[el('div',{class:'empty'},'Eşleşen beceri yok.')]);
  }
  inp.addEventListener('input',function(e){q=e.target.value;draw()});draw();
  fill(d,el('h2',{},'Seviye '+lv+' becerileri'),info,inp,list,el('div',{class:'acts'},el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));d.showModal();
}
function renderLive(){
  var act=runsActive();$('liveSub').textContent=act.length?act.length+' çalışma sürüyor':'Şu an çalışan yok';
  $('liveRuns').replaceChildren.apply($('liveRuns'),act.length?act.map(function(r){
    var task=S.tasks.filter(function(t){return t.id===r.taskId})[0],label=r.kind==='plan'?'Plan: '+(r.project||''):(r.kind==='chat'?'Mesaja yanıt':r.kind==='review'?'İnceleme':(task?'#'+task.id+' '+task.title:'Görev'));
    return el('div',{class:'runrow'},el('span',{class:'kind '+(r.kind||'worker')},r.kind==='plan'?'PLAN':(r.kind==='review'?'İNCELEME':(r.kind==='chat'?'SOHBET':(r.kind==='triage'?'TRİYAJ':'İŞÇİ')))),
      el('div',{class:'tx'},el('b',{},r.model),' · '+label),el('span',{class:'el','data-start':r.startedAt},fmtDur(S.now-Date.parse(r.startedAt))),
      el('button',{class:'btn sm bad',onclick:function(){api('/api/run/stop',{id:r.id},true)}},'Durdur'))}):[el('div',{class:'empty'},'Görev gelince dağıtıcı otomatik başlatır; burada canlı görünür.')]);
}
setInterval(function(){if(!S)return;document.querySelectorAll('.el[data-start]').forEach(function(n){n.textContent=fmtDur(Date.now()-Date.parse(n.getAttribute('data-start')))})},1000);

/* ---- manual (IDE) agents ---- */
function editProfile(p){
  editing=p.name;var f=$('profForm');$('manualBox').open=true;
  f.name.value=p.name;f.name.readOnly=true;f.model.value=p.model;f.project.value=p.project||'';f.enabled.checked=p.enabled;f.extraInstructions.value=p.extraInstructions||'';
  f.scrollIntoView({behavior:'smooth'});
}
function clearProfile(){editing=null;var f=$('profForm');f.reset();f.name.readOnly=false;f.enabled.checked=true}
function profBody(p,over){var b={name:p.name,model:p.model,enabled:p.enabled,skills:p.skills,project:p.project||'',extraInstructions:p.extraInstructions||''};for(var k in over)b[k]=over[k];return b}
async function showSetup(name){
  var r=await fetch('/api/profile/setup?name='+encodeURIComponent(name));var j=await r.json();if(!r.ok){alert(j.error);return}
  var d=$('setupDlg'),mcp=JSON.stringify(j.mcp,null,2);
  function copy(txt,btn){navigator.clipboard.writeText(txt).then(function(){btn.textContent='Kopyalandı ✓'})}
  var b1=el('button',{class:'btn sm',onclick:function(){copy(mcp,b1)}},'Kopyala'),b2=el('button',{class:'btn sm',onclick:function(){copy(j.prompt,b2)}},'Kopyala');
  d.replaceChildren(el('h2',{},'Antigravity IDE kurulumu: '+name),
    el('p',{class:'meta'},'1) Antigravity → Agent paneli → ⋯ → MCP Servers → Manage MCP Servers → View raw config. Bu bloğu mevcut "mcpServers" içine ekleyin (sunucu adı: '+j.server+'). Kaydedince sunucuyu yenileyin.'),
    el('pre',{},mcp),b1,
    el('p',{class:'meta'},'2) IDE içinde bu ajan için yeni bir oturum açın, "'+(S.profiles[name]?S.profiles[name].model:'')+'" modelini seçin ve şu komutu yapıştırın:'),
    el('pre',{},j.prompt),b2,el('div',{class:'acts'},el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));
  d.showModal();
}
function renderProfiles(){
  var ps=Object.values(S.profiles);
  $('profList').replaceChildren.apply($('profList'),ps.length?ps.map(function(p){
    var a=S.agents[p.name],on=a&&online(a);
    var acts=[el('button',{class:'btn sm',onclick:function(){editProfile(p)}},'Düzenle'),
      el('button',{class:'btn sm',onclick:function(){api('/api/profile',profBody(p,{enabled:!p.enabled}),true)}},p.enabled?'Kapat':'Aç'),
      el('button',{class:'btn sm',onclick:function(){showSetup(p.name)}},'IDE kurulumu'),
      el('button',{class:'btn sm bad',onclick:function(){if(confirm(p.name+' silinsin mi?'))api('/api/profile/delete',{name:p.name},true)}},'Sil')];
    var open=S.tasks.filter(function(t){return t.assignee===p.name&&t.status!=='done'});
    return el('div',{class:'gcard'},el('h3',{},p.name,el('span',{class:'bd '+(!p.enabled?'':(on?'ok':''))},!p.enabled?'kapalı':(on?'IDE bağlı':'bağlı değil'))),
      el('div',{class:'s'},'Model: ',el('b',{},p.model),' · Proje: '+(p.project||'—')+' · Açık görev: '+open.length),el('div',{class:'row'},acts))}):[el('div',{class:'empty'},'Henüz elle çalışan ajan yok.')]);
}

/* ---- Beceriler ---- */
var skillQuery="",skillLimit=48,skillShown={},skillText={};
async function editSkill(k){var j=await(await fetch("/api/skill?name="+encodeURIComponent(k.name))).json();var f=$("skillForm");f.name.value=k.name;f.description.value=k.description||"";f.content.value=j.content||"";f.global.checked=!!k.global;f.scrollIntoView({behavior:"smooth"})}
function targetsRow(k){
  var lv=k.levels||[],all=!!k.global,mg=!!k.manager,kb=Math.max(1,Math.round((k.size||0)/1024));
  function set(patch){
    var b={name:k.name,global:all,manager:mg,levels:lv};for(var x in patch)b[x]=patch[x];
    var adds=(patch.global===true)||(patch.manager===true)||(patch.levels&&patch.levels.length>lv.length);
    if(adds&&kb>8&&!confirm(k.name+" "+kb+" KB; hedef ajanların her istemine eklenir ve yer kaplar (istem sınırı küçüktür). Yine de eklensin mi?"))return;
    api("/api/skill/targets",b,true)}
  function chip(label,on,fn,title){return el("button",{type:"button",class:"tgt"+(on?" on":""),title:title,onclick:fn},label)}
  return el("div",{class:"row",style:"align-items:center;gap:4px"},el("span",{class:"hint"},"Kime:"),
    chip("Tümü",all,function(){set({global:!all})},"Tüm işçiler ve üst ajan"),
    chip("Üst ajan",mg,function(){set({manager:!mg})},"Planlama ve incelemede üst ajan"),
    [1,2,3,4,5,6].map(function(n){var on=lv.indexOf(n)>=0;return chip(String(n),on,function(){set({levels:on?lv.filter(function(x){return x!==n}):lv.concat([n]).sort()})},"Seviye "+n+" işçileri ("+LVN[n]+")")}));
}
function skillCard(k){
  var pre=el("pre",{style:skillShown[k.name]?"display:block":"display:none"},skillText[k.name]||"Yükleniyor…"),loaded=skillText[k.name]!==undefined;
  var show=el("button",{class:"btn sm",onclick:async function(){var vis=pre.style.display==="none";pre.style.display=vis?"block":"none";show.textContent=vis?"Gizle":"Göster";skillShown[k.name]=vis;if(vis&&!loaded){var j=await(await fetch("/api/skill?name="+encodeURIComponent(k.name))).json();skillText[k.name]=j.content||"(boş)";pre.textContent=skillText[k.name];loaded=true}}},skillShown[k.name]?"Gizle":"Göster");
  var kb=Math.max(1,Math.round((k.size||0)/1024)),lv=k.levels||[];
  return el("div",{class:"gcard"},el("h3",{},k.name,k.global?el("span",{class:"bd ok"},"tüm ajanlar"):null,k.manager?el("span",{class:"bd ok"},"üst ajan"):null,lv.length?el("span",{class:"bd ok"},"Sv "+lv.join(",")):null,k.source?el("span",{class:"bd"},k.source):null),
    k.description?el("div",{class:"s",style:"display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden"},k.description):null,
    el("div",{class:"s"},kb+" KB"),targetsRow(k),pre,
    el("div",{class:"row"},show,el("button",{class:"btn sm",onclick:function(){editSkill(k)}},"Düzenle"),
      el("button",{class:"btn sm bad",onclick:function(){if(confirm(k.name+" silinsin mi?"))api("/api/skill/delete",{name:k.name},true)}},"Sil")));
}
function renderSkills(){
  var all=Object.values(S.skills).sort(function(a,b){return a.name<b.name?-1:1}),q=skillQuery.toLowerCase().trim();
  var ks=q?all.filter(function(k){var hay=(k.name+" "+(k.description||"")+" "+(k.source||"")).toLowerCase();return q.split(/ +/).every(function(w){return hay.indexOf(w)>=0})}):all;
  if($("skillApplied").checked)ks=ks.filter(function(k){return k.global||k.manager||(k.levels&&k.levels.length)});
  $("skillCount").textContent=ks.length+" / "+all.length+" beceri";
  var shown=ks.slice(0,skillLimit);
  $("skillList").replaceChildren.apply($("skillList"),shown.length?shown.map(skillCard):[el("div",{class:"empty"},all.length?"Eşleşen beceri yok.":"Henüz beceri yok. Bir SKILL.md / .md dosyası yükleyin.")]);
  $("skillMore").style.display=ks.length>skillLimit?"":"none";$("skillMore").textContent="Daha fazla göster ("+(ks.length-skillLimit)+" kaldı)";
}

/* ---- Projeler ---- */
var PLAN_BADGE={idle:['Planlanmadı',''],planning:['Planlanıyor…','warn'],ready:['Plan hazır','ok'],error:['Plan hatası','bad']};
function stackBar(ts){
  var order=[['todo','#94a3b8'],['in_progress','#38bdf8'],['review','#fbbf24'],['blocked','#fb7185'],['done','#34d399']],n=ts.length||1;
  return [el('div',{class:'stack'},order.map(function(o){var c=ts.filter(function(t){return t.status===o[0]}).length;return c?el('i',{style:'width:'+(100*c/n)+'%;background:'+o[1],title:o[0]+': '+c}):null})),
    el('div',{class:'legend'},order.map(function(o){var c=ts.filter(function(t){return t.status===o[0]}).length;return c?el('span',{},el('i',{style:'background:'+o[1]}),(STATUS.filter(function(s){return s[0]===o[0]})[0][1])+' '+c):null}))];
}
function histogram(ts){
  var counts=[1,2,3,4,5,6].map(function(l){return ts.filter(function(t){return (t.level||3)===l}).length}),mx=Math.max.apply(null,counts)||1;
  return el('div',{class:'hist'},counts.map(function(c,i){return el('div',{title:'Seviye '+(i+1)+': '+c+' görev'},c||'',el('i',{style:'height:'+Math.max(2,Math.round(40*c/mx))+'px;background:'+LVC[i+1]+(c?'':'44')}),'S'+(i+1))}));
}
async function loadFiles(name){try{var j=await(await fetch('/api/project/files?name='+encodeURIComponent(name))).json();FILES[name]=j.files||[]}catch(e){FILES[name]=[]}renderProjects()}
function uploadFiles(name,list){
  Array.prototype.forEach.call(list,function(f){
    if(f.size>25*1024*1024){alert(f.name+' 25 MB sınırını aşıyor.');return}
    var rd=new FileReader();rd.onload=async function(){var b64=String(rd.result).split(',')[1]||'';var r=await api('/api/project/upload',{name:name,filename:f.name,data:b64},true);if(r){toast(f.name+' yüklendi');loadFiles(name)}};rd.readAsDataURL(f)});
}
function projCard(p){
  var ts=S.tasks.filter(function(t){return t.project===p.name}),pb=PLAN_BADGE[p.planStatus||'idle'],planning=p.planStatus==='planning',files=FILES[p.name]||[];
  var ta=el('textarea',{placeholder:'Ne istediğinizi yazın: hedef, kullanıcılar, kısıtlar, teknoloji, teslim beklentisi…',oninput:function(e){briefDraft[p.name]=e.target.value}});ta.value=briefDraft[p.name]!==undefined?briefDraft[p.name]:(p.brief||'');
  var convTa=el('textarea',{style:'min-height:56px',placeholder:'Örn: Dosya, sınıf ve değişken adları İngilizce olsun (Reservation.Core gibi). Test çerçevesi xUnit. Kısa, anlaşılır commit mesajları.',oninput:function(e){convDraft[p.name]=e.target.value}});convTa.value=convDraft[p.name]!==undefined?convDraft[p.name]:(p.conventions||'');
  var fi=el('input',{type:'file',multiple:'',accept:'.md,.markdown,.txt,.pdf,.json,.yaml,.yml,.csv',style:'display:none',onchange:function(e){uploadFiles(p.name,e.target.files);e.target.value=''}});
  var dz=el('div',{class:'drop2',onclick:function(){fi.click()},
    ondragover:function(e){e.preventDefault();dz.classList.add('over')},ondragleave:function(){dz.classList.remove('over')},
    ondrop:function(e){e.preventDefault();dz.classList.remove('over');uploadFiles(p.name,e.dataTransfer.files)}},'PDF / MD gereksinim dosyalarını buraya bırakın veya seçin',fi);
  var planRun=S.runs.filter(function(r){return r.kind==='plan'&&r.project===p.name}).slice(-1)[0];
  var planBtn=el('button',{class:'btn pri',disabled:(planning||S.managerBusy)?'':null,onclick:async function(){if(briefDraft[p.name]!==undefined||convDraft[p.name]!==undefined){var bp={name:p.name};if(briefDraft[p.name]!==undefined)bp.brief=briefDraft[p.name];if(convDraft[p.name]!==undefined)bp.conventions=convDraft[p.name];await api('/api/project/brief',bp,true);delete briefDraft[p.name];delete convDraft[p.name]}var r=await api('/api/project/plan',{name:p.name},true);if(r)toast('Üst ajan planlamaya başladı')}},planning?[el('span',{class:'spin'}),'Planlanıyor…']:(p.planStatus==='ready'?'Yeniden planla':'Planla'));
  return el('div',{class:'proj'},
    el('div',{class:'ph'},el('div',null,el('h3',{},p.name,el('span',{class:'bd '+(p.git?'ok':'')},p.git?'git':'git değil'),el('span',{class:'bd '+pb[1]},pb[0])),el('div',{class:'path'},p.path)),
      el('div',{class:'row'},el('button',{class:'btn sm',onclick:function(){projFilter=p.name;setView('board');render()}},'Panoda göster'),el('button',{class:'btn sm bad',onclick:function(){if(confirm(p.name+' listeden kaldırılsın mı? (klasör silinmez)'))api('/api/project/delete',{name:p.name},true)}},'Kaldır'))),
    el('div',null,el('div',{class:'sec'},'1 · Ne istiyorsunuz?'),ta,el('div',{class:'row',style:'margin-top:6px'},el('button',{class:'btn sm',onclick:async function(){await api('/api/project/brief',{name:p.name,brief:ta.value});delete briefDraft[p.name]}},'Brief\\'i kaydet'),el('span',{class:'hint'},'İsteğe bağlı; gereksinim dosyaları varsa onlar esastır.'))),
    el('div',null,el('div',{class:'sec'},'Kurallar ve standartlar (tüm ajanlara uygulanır)'),convTa,el('div',{class:'row',style:'margin-top:6px'},el('button',{class:'btn sm',onclick:async function(){await api('/api/project/brief',{name:p.name,conventions:convTa.value});delete convDraft[p.name]}},'Kuralları kaydet'),el('span',{class:'hint'},'Bağlayıcıdır: görev metniyle çelişirse kural geçer; üst ajan incelemede de buna bakar.'))),
    el('div',null,el('div',{class:'sec'},'2 · Gereksinim dosyaları'),dz,
      files.map(function(f){var up=f.where==='uploaded in the app';return el('div',{class:'frow'},el('span',{class:'n',title:f.path},f.name),el('span',{class:'row'},el('span',{class:'bd'},up?'yüklendi':'proje klasöründe'),up?el('button',{class:'btn sm bad',onclick:async function(){await api('/api/project/file/delete',{name:p.name,filename:f.name},true);loadFiles(p.name)}},'Sil'):null))}),
      !files.length?el('div',{class:'hint',style:'margin-top:6px'},'Dosya yok. Proje klasörünüzdeki .md / .pdf dosyaları (kök, docs/) otomatik okunur; ayrıca buraya yükleyebilirsiniz.'):null),
    el('div',null,el('div',{class:'sec'},'3 · Plan'),
      el('div',{class:'row'},planBtn,el('button',{class:'btn',onclick:function(){openMd(p.name,'roadmap')}},'Yol haritasını aç'),el('button',{class:'btn',onclick:function(){openMd(p.name,'report')}},'Rapor'),
        S.managerBusy&&!planning?el('span',{class:'hint'},'Üst ajan başka bir işte…'):null),
      p.planNote?el('div',{class:'hint',style:'margin-top:6px;white-space:pre-wrap'},p.planNote):null,
      planRun?el('details',{open:planning?'':null},el('summary',{},'Üst ajan çıktısı ('+planRun.status+')'),el('pre',{},planRun.output||'(henüz çıktı yok)')):null),
    ts.length?el('div',null,el('div',{class:'sec'},'Görevler ('+ts.length+')'),stackBar(ts),el('div',{class:'sec',style:'margin-top:12px'},'Zorluk dağılımı'),histogram(ts)):null);
}
function renderProjects(){
  var ps=Object.values(S.projects);
  $('projList').replaceChildren.apply($('projList'),ps.length?ps.map(projCard):[el('div',{class:'empty'},'Henüz proje yok. Yukarıdan bir klasör ekleyin.')]);
}

/* ---- markdown viewer (roadmap / report) ---- */
function inline(text){var out=[];text.split(BT).forEach(function(p,i){if(i%2===1)out.push(el('code',{},p));else p.split('**').forEach(function(q,j){out.push(j%2===1?el('b',{},q):q)})});return out}
function mdToDom(text){
  var root=el('div',{class:'md'}),lines=text.split(String.fromCharCode(10)),i=0,fence=BT+BT+BT;
  while(i<lines.length){
    var l=lines[i];
    if(l.indexOf(fence)===0){var code=[];i++;while(i<lines.length&&lines[i].indexOf(fence)!==0){code.push(lines[i]);i++}i++;root.append(el('pre',{},code.join(String.fromCharCode(10))));continue}
    var h=/^(#{1,3})\\s+(.*)$/.exec(l);if(h){root.append(el('h'+h[1].length,{},inline(h[2])));i++;continue}
    if(/^\\s*\\|.*\\|\\s*$/.test(l)){var rows=[];while(i<lines.length&&/^\\s*\\|.*\\|\\s*$/.test(lines[i])){rows.push(lines[i]);i++}
      var cells=function(r){return r.trim().replace(/^\\|/,'').replace(/\\|$/,'').split('|').map(function(c){return c.trim()})};
      var head=cells(rows[0]),body=rows.slice(1).filter(function(r){return !/^\\s*\\|?[\\s:-]+\\|[\\s|:-]*$/.test(r)}).map(cells);
      root.append(el('table',{},el('thead',{},el('tr',{},head.map(function(c){return el('th',{},inline(c))}))),el('tbody',{},body.map(function(r){return el('tr',{},r.map(function(c){return el('td',{},inline(c))}))}))));continue}
    if(/^\\s*([-*]|\\d+\\.)\\s+/.test(l)){var ord=/^\\s*\\d+\\./.test(l),items=[];while(i<lines.length&&/^\\s*([-*]|\\d+\\.)\\s+/.test(lines[i])){items.push(lines[i].replace(/^\\s*([-*]|\\d+\\.)\\s+/,''));i++}root.append(el(ord?'ol':'ul',{},items.map(function(t){return el('li',{},inline(t))})));continue}
    if(!l.trim()){i++;continue}
    var para=[l];i++;while(i<lines.length&&lines[i].trim()&&!/^(#{1,3}\\s|\\s*\\|.*\\||\\s*([-*]|\\d+\\.)\\s)/.test(lines[i])&&lines[i].indexOf(fence)!==0){para.push(lines[i]);i++}
    root.append(el('p',{},inline(para.join(' '))));
  }
  return root;
}
async function openMd(name,which){
  var d=$('mdDlg');d.replaceChildren(el('h2',{},name+' · '+(which==='report'?'Rapor':'Yol haritası')),el('div',{class:'empty'},'Yükleniyor…'));d.showModal();
  var r=await fetch('/api/project/roadmap?name='+encodeURIComponent(name)+'&which='+which),j=await r.json();
  fill(d,el('h2',{},name+' · '+(which==='report'?'Rapor':'Yol haritası')),
    r.ok?[el('div',{class:'meta'},'.collab/'+j.file),mdToDom(j.content)]:el('div',{class:'empty'},(which==='report'?'Rapor':'Yol haritası')+' henüz yok. '+(which==='roadmap'?'Önce "Planla" deyin.':'Tüm görevler bitince üst ajan yazar.')),
    el('div',{class:'acts'},el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));
}

/* ---- Takımlar ---- */
function teamWaitFor(t){var tm=t.team&&S.teams[t.team];if(!tm)return [];return tm.startAfter.filter(function(n){return S.tasks.some(function(x){return x.team===n&&x.status!=='done'})})}
function teamPeers(t){return Object.keys(S.teams).filter(function(n){return n!==t.name&&(t.talksTo.indexOf(n)>=0||S.teams[n].talksTo.indexOf(t.name)>=0)}).sort()}
function teamCard(t){
  var ts=S.tasks.filter(function(x){return x.team===t.name}),done=ts.filter(function(x){return x.status==='done'}).length;
  var w=t.startAfter.filter(function(n){return S.tasks.some(function(x){return x.team===n&&x.status!=='done'})}),peers=teamPeers(t);
  var state=!t.startAfter.length?el('span',{class:'bd'},'Hemen başlar (paralel)'):(w.length?el('span',{class:'bd warn'},'Bekliyor: '+w.join(', ')):el('span',{class:'bd ok'},'Sırası geldi'));
  return el('div',{class:'box'},
    el('div',{class:'boxh'},el('h3',{},t.name),el('span',{class:'sub'},t.description||''),state),
    el('div',{class:'meta'},'Proje: ',el('b',{},t.project||'—'),' · Görev: ',el('b',{},ts.length+' ('+done+' bitti)'),' · Beceri: ',el('b',{},String(t.skills.length)),t.ownsApi?' · API sözleşmesinin sahibi':''),
    ts.length?stackBar(ts):null,
    t.startAfter.length?el('div',{class:'meta',style:'margin-top:6px'},'Şu takımlar bitince başlar: ',el('b',{},t.startAfter.join(', '))):null,
    peers.length?el('div',{class:'row',style:'margin-top:8px'},el('span',{class:'meta'},'Haberleşir:'),peers.map(function(p){return el('button',{class:'btn sm',onclick:function(){openBridge(t.name,p)}},p+' · API ve yazışma')})):null,
    el('div',{class:'acts',style:'margin-top:10px'},el('button',{class:'btn',onclick:function(){openTeamEditor(t)}},'Düzenle'),
      el('button',{class:'btn',onclick:function(){if(confirm(t.name+' takımı silinsin mi? Görevleri silinmez, takımsız kalır.'))api('/api/team/delete',{name:t.name})}},'Sil')));
}
function renderTeams(){
  var names=Object.keys(S.teams).sort();
  $('teamList').replaceChildren.apply($('teamList'),names.length?names.map(function(n){return teamCard(S.teams[n])}):[el('div',{class:'empty'},'Henüz takım yok. Örneğin "backend" ve "frontend" kurun; frontend backend bitince başlasın ya da ikisi aynı anda çalışıp API sözleşmesini birlikte yazsın.')]);
}
function openBridge(a,b){
  var d=$('teamDlg'),body=el('div',null,el('div',{class:'empty'},'Yükleniyor…'));
  fill(d,el('h2',{},a+' ↔ '+b),body,el('div',{class:'acts'},el('button',{class:'btn',onclick:function(){d.close()}},'Kapat')));
  if(!d.open)d.showModal();
  async function load(){
    var j;try{j=await(await fetch('/api/bridge?a='+encodeURIComponent(a)+'&b='+encodeURIComponent(b))).json()}catch(e){j={error:'okunamadı'}}
    if(j.error){fill(body,el('div',{class:'empty'},j.error));return}
    var say=el('input',{class:'inp',style:'flex:1;min-width:200px',placeholder:'Takımlara mesaj yazın (kanala eklenir)…'});
    function send(){var t=say.value.trim();if(!t)return;api('/api/bridge/say',{a:a,b:b,text:t},true).then(function(r){if(r)load()})}
    say.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();send()}});
    fill(body,
      el('div',{class:'meta'},'API sözleşmesini yazan takım: ',el('b',{},j.owner),' · Klasör: '+j.dir),
      el('h3',{},'API.md'),
      j.apiSize?el('div',{class:'md',style:'max-height:36vh;overflow:auto'},mdToDom(j.api)):el('div',{class:'empty'},'Henüz yazılmadı.'),
      el('h3',{},'CHANNEL.md (takımlar arası mesajlar)'),
      el('pre',{style:'max-height:30vh;overflow:auto'},j.channel||'(mesaj yok)'),
      el('div',{class:'row'},say,el('button',{class:'btn sm',onclick:send},'Gönder'),el('button',{class:'btn sm',onclick:load},'Yenile')));
  }
  load();
}
function openTeamEditor(t){
  var d=$('teamDlg'),isNew=!t,cur=t||{name:'',description:'',project:'',instructions:'',skills:[],startAfter:[],talksTo:[],ownsApi:false};
  var sel=new Set(cur.skills),after=new Set(cur.startAfter),talk=new Set(cur.talksTo),q='';
  var nm=el('input',{class:'inp',placeholder:'takım adı (örn. backend)',maxlength:'40',style:'width:100%'});nm.value=cur.name;if(!isNew)nm.readOnly=true;
  var ds=el('input',{class:'inp',placeholder:'ne yapar? (üst ajan buna bakarak görev dağıtır)',maxlength:'300',style:'width:100%'});ds.value=cur.description||'';
  var pj=el('select',{class:'sel',style:'width:100%'},[el('option',{value:''},'Proje: —')].concat(Object.keys(S.projects).map(function(n){return el('option',{value:n},'Proje: '+n)})));pj.value=cur.project||'';
  var ins=el('textarea',{placeholder:'Bu takımın işçilerine kalıcı talimat: üslup, teknoloji tercihleri, tasarım dili…',style:'min-height:90px'});ins.value=cur.instructions||'';
  var own=el('input',{type:'checkbox'});own.checked=!!cur.ownsApi;
  var others=Object.keys(S.teams).filter(function(n){return n!==cur.name}).sort();
  function checks(set,names){return names.length?names.map(function(n){var cb=el('input',{type:'checkbox',onchange:function(e){if(e.target.checked)set.add(n);else set.delete(n)}});cb.checked=set.has(n);return el('label',{class:'chk',style:'margin-right:14px'},cb,n)}):el('span',{class:'empty'},'Başka takım yok.')}
  var info=el('div',{class:'meta',style:'margin:6px 0'}),list=el('div',{style:'max-height:34vh;overflow:auto;display:flex;flex-direction:column;gap:4px'}),srch=el('input',{class:'inp',placeholder:'Becerilerde ara (örn. design, security)…',style:'flex:1;min-width:200px'});
  function matches(){var words=q.toLowerCase().split(' ').filter(Boolean);return Object.values(S.skills).sort(function(a,b){return a.name<b.name?-1:1}).filter(function(k){var hay=(k.name+' '+(k.description||'')+' '+(k.source||'')).toLowerCase();return words.every(function(w){return hay.indexOf(w)>=0})})}
  function draw(){
    var ms=matches(),kb=Math.round(Array.from(sel).reduce(function(n,x){return n+((S.skills[x]&&S.skills[x].size)||0)},0)/1024);
    info.textContent=sel.size+' beceri seçili ('+kb+' KB). Takımın işçileri hepsini bilir: istemin içine ilk ~12 KB sığar, gerisi liste olarak verilir ve işçi gerekeni dosyadan okur. Eşleşen: '+ms.length+'.';
    list.replaceChildren.apply(list,ms.length?ms.slice(0,100).map(function(k){
      var cb=el('input',{type:'checkbox',onchange:function(e){if(e.target.checked)sel.add(k.name);else sel.delete(k.name);draw()}});cb.checked=sel.has(k.name);
      return el('label',{class:'chk',style:'padding:6px 8px;background:var(--card2);border:1px solid var(--line);border-radius:4px;align-items:flex-start'},cb,el('span',{style:'min-width:0'},el('b',{style:'color:var(--fg);font-weight:600'},k.name+' '),el('span',{class:'bd'},Math.max(1,Math.round((k.size||0)/1024))+' KB'),el('div',{class:'hint',style:'font:400 11px/16px var(--sans);color:var(--mut)'},(k.description||'').slice(0,140))))}):[el('div',{class:'empty'},'Eşleşen beceri yok.')]);
  }
  srch.addEventListener('input',function(e){q=e.target.value;draw()});draw();
  function save(){api('/api/team',{name:nm.value.trim(),description:ds.value,project:pj.value,instructions:ins.value,skills:Array.from(sel),startAfter:Array.from(after),talksTo:Array.from(talk),ownsApi:own.checked}).then(function(r){if(r)d.close()})}
  fill(d,el('h2',{},isNew?'Yeni takım':cur.name+' takımı'),
    el('h3',{},'Ad ve görev'),nm,el('div',{style:'height:6px'}),ds,el('div',{style:'height:6px'}),pj,
    el('h3',{},'Talimat'),ins,
    el('h3',{},'Çalışma sırası'),el('div',{class:'meta'},'Hiçbiri seçili değilse takım hemen başlar ve diğer takımlarla aynı anda çalışır. Seçerseniz, seçilen takımların bütün görevleri bitince başlar.'),el('div',{class:'row',style:'margin-top:6px'},checks(after,others)),
    el('h3',{},'Haberleşme (API sözleşmesi ve mesajlaşma)'),el('div',{class:'meta'},'Seçilen takımlarla ortak bir klasör paylaşır: API.md (sözleşme) ve CHANNEL.md (mesajlar). İşçiler ikisini de istemlerinde görür.'),el('div',{class:'row',style:'margin-top:6px'},checks(talk,others)),
    el('label',{class:'chk',style:'margin-top:8px'},own,'Bu takım API sözleşmesini yazar (API.md sahibi)'),
    el('h3',{},'Beceriler'),el('div',{class:'row',style:'margin-bottom:6px'},srch,
      el('button',{class:'btn sm',onclick:function(){matches().forEach(function(k){sel.add(k.name)});draw()}},'Görünenleri seç'),
      el('button',{class:'btn sm',onclick:function(){matches().forEach(function(k){sel.delete(k.name)});draw()}},'Görünenleri kaldır')),info,list,
    el('div',{class:'acts'},el('button',{class:'btn pri',onclick:save},'Kaydet'),el('button',{class:'btn',onclick:function(){d.close()}},'Vazgeç')));
  d.showModal();
}
$('teamNew').addEventListener('click',function(){openTeamEditor(null)});

/* ---- Canlı: değişiklikler + önizleme ---- */
var WATCH={src:'',file:'',sig:null,auto:true,ext:'',busy:false,timer:null,mode:'both',previewUrl:''};
var WNL=String.fromCharCode(10);
function watchSources(){
  var out=[],nm=function(id){var t=S.tasks.filter(function(x){return x.id===id})[0];return t?t.title.slice(0,46):''};
  S.runs.filter(function(r){return r.kind==='worker'&&r.status==='running'&&S.running.indexOf(r.id)>=0}).forEach(function(r){out.push({id:'run:'+r.id,label:'● Çalışıyor: #'+r.taskId+' '+nm(r.taskId)+' ('+r.agent+')'})});
  Object.keys(S.projects).forEach(function(n){out.push({id:'proj:'+n,label:'Proje: '+n+' (çalışma dizini)'})});
  S.runs.filter(function(r){return r.kind==='worker'&&r.status!=='running'&&(r.baseCommit||r.branch)}).slice(-12).reverse().forEach(function(r){out.push({id:'run:'+r.id,label:'Son: #'+r.taskId+' '+nm(r.taskId)+' · çalışma '+r.id})});
  return out;
}
function watchFillSources(){
  var sel=$('watchSrc'),srcs=watchSources(),cur=WATCH.src;
  if(!srcs.length){sel.replaceChildren(el('option',{value:''},'Kaynak yok: önce bir proje ekleyin'));WATCH.src='';return}
  if(!cur||!srcs.some(function(x){return x.id===cur})){var run=srcs.filter(function(x){return x.id.indexOf('run:')===0&&x.label.indexOf('●')===0})[0];cur=(run||srcs[0]).id;watchPick(cur,true)}
  sel.replaceChildren.apply(sel,srcs.map(function(x){return el('option',{value:x.id},x.label)}));
  sel.value=WATCH.src;
}
function watchPick(id,quiet){
  WATCH.src=id;WATCH.file='';WATCH.sig=null;try{localStorage.setItem('watchSrc',id)}catch(e){}
  $('wFiles').replaceChildren();$('wDiff').replaceChildren();
  if(!quiet)watchPoll();
  watchPreviewSelect();
}
async function watchPreviewSelect(){
  if(WATCH.ext||!WATCH.src)return;
  var note=$('watchNote');
  try{
    var r=await fetch('/api/preview/select',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({src:WATCH.src})});
    var j=await r.json().catch(function(){return {}});
    if(!r.ok){note.textContent=j.error||'Önizleme açılamadı';$('watchFrame').removeAttribute('src');$('wUrl').textContent='';return}
    WATCH.previewUrl=j.url;
    if(j.suggestedUrl)$('watchUrl').placeholder='önerilen: '+j.suggestedUrl+' (uygulama çalışırken)';
    note.textContent=(!j.hasIndex&&j.suggestedUrl)?'Statik sayfa yok. Uygulamayı çalıştırıp şu adresi yazın: '+j.suggestedUrl:'';
    var f=$('watchFrame');f.setAttribute('src',j.url);$('wUrl').textContent=j.url;
  }catch(e){note.textContent='Önizleme sunucusuna ulaşılamadı'}
}
function watchReload(){var f=$('watchFrame'),u=f.getAttribute('src');if(u)f.setAttribute('src',u)}
function renderDiff(text,truncated){
  var box=$('wDiff'),lines=String(text).split(WNL),cap=1500,rows=[];
  lines.slice(0,cap).forEach(function(l){
    var c='ctx',h=l.charAt(0);
    if(l.indexOf('+++')===0||l.indexOf('---')===0||l.indexOf('diff ')===0||l.indexOf('index ')===0)c='meta';
    else if(h==='+')c='add';else if(h==='-')c='del';else if(h==='@')c='hunk';
    rows.push(el('div',{class:c},l===''?' ':l));
  });
  if(lines.length>cap||truncated)rows.push(el('div',{class:'meta'},'… diff kısaltıldı'));
  box.replaceChildren.apply(box,rows);
}
async function watchLoadDiff(){
  if(!WATCH.file)return;
  try{
    var j=await(await fetch('/api/changes/diff?src='+encodeURIComponent(WATCH.src)+'&file='+encodeURIComponent(WATCH.file))).json();
    if(j.error){$('wDiff').replaceChildren(el('div',{class:'meta'},j.error));return}
    var keep=$('wDiff').scrollTop;renderDiff(j.diff,j.truncated);$('wDiff').scrollTop=keep;
  }catch(e){}
}
function renderChanges(j){
  var box=$('wFiles'),files=j.files||[];
  var add=files.reduce(function(n,f){return n+f.add},0),del=files.reduce(function(n,f){return n+f.del},0);
  $('wSub').textContent=files.length+' dosya · +'+add+' −'+del+(j.source&&j.source.live?' · canlı':'');
  var rows=files.map(function(f){
    var cls=f.status==='?'?'q':f.status,tag=f.status==='?'?'U':f.status;
    return el('div',{class:'wfile'+(f.path===WATCH.file?' sel':''),title:f.path,onclick:function(){WATCH.file=f.path;renderChanges(j);watchLoadDiff()}},
      el('span',{class:'st '+cls},tag),el('span',{class:'nm'},f.path),el('span',{class:'pl'},f.add?'+'+f.add:''),el('span',{class:'mi'},f.del?'−'+f.del:''))});
  if(!rows.length)rows=[el('div',{class:'empty',style:'padding:10px 12px'},j.note||'Henüz değişiklik yok. Ajan dosya yazdıkça burada görünür.')];
  else if(j.note)rows.unshift(el('div',{class:'empty',style:'padding:6px 12px'},j.note));
  box.replaceChildren.apply(box,rows);
  if(WATCH.file&&!files.some(function(f){return f.path===WATCH.file})){WATCH.file='';$('wDiff').replaceChildren()}
  else if(!WATCH.file&&files.length){WATCH.file=files[0].path;renderChanges(j);watchLoadDiff()}
}
async function watchPoll(){
  if(view!=='live'||WATCH.busy||!WATCH.src)return;
  WATCH.busy=true;
  try{
    var r=await fetch('/api/changes?src='+encodeURIComponent(WATCH.src)),j=await r.json();
    if(j.error){$('wFiles').replaceChildren(el('div',{class:'empty',style:'padding:10px 12px'},j.error));$('wSub').textContent='';$('wDiff').replaceChildren()}
    else{
      renderChanges(j);
      var sig=JSON.stringify((j.files||[]).map(function(f){return [f.path,f.status,f.add,f.del,f.mtime]}));
      if(WATCH.sig!==sig){var first=WATCH.sig===null;WATCH.sig=sig;if(!first){if(WATCH.auto)watchReload();watchLoadDiff()}}
    }
  }catch(e){}
  WATCH.busy=false;
}
function watchApplyMode(){
  var m=$('watchMode').value;WATCH.mode=m;
  $('wChanges').style.display=m==='preview'?'none':'';$('wPreview').style.display=m==='changes'?'none':'';
  $('wgrid').className='wgrid'+(m==='both'?'':' one');
}
function watchEnter(){
  try{var s=localStorage.getItem('watchSrc');if(s&&!WATCH.src)WATCH.src=s}catch(e){}
  watchFillSources();watchApplyMode();
  if(!WATCH.timer)WATCH.timer=setInterval(function(){if(S){watchFillSources();watchPoll()}},2500);
  watchPreviewSelect();watchPoll();
}
function watchRunOf(taskId){
  var r=S.runs.filter(function(x){return x.taskId===taskId&&x.kind==='worker'&&x.status==='running'&&S.running.indexOf(x.id)>=0})[0];
  if(!r){toast('Bu görev şu an çalışmıyor');return}
  WATCH.src='run:'+r.id;WATCH.file='';WATCH.sig=null;try{localStorage.setItem('watchSrc',WATCH.src)}catch(e){}
  setView('live');
}
function watchStop(){if(WATCH.timer){clearInterval(WATCH.timer);WATCH.timer=null}}
$('watchSrc').addEventListener('change',function(e){WATCH.ext='';$('watchUrl').value='';watchPick(e.target.value)});
$('watchMode').addEventListener('change',watchApplyMode);
$('watchAuto').addEventListener('change',function(e){WATCH.auto=e.target.checked});
$('watchReload').addEventListener('click',watchReload);
$('watchOpen').addEventListener('click',function(){
  var v=$('watchUrl').value.trim(),note=$('watchNote');
  if(!v){WATCH.ext='';watchPreviewSelect();return}
  if(!/^https?:[/][/]/i.test(v)){note.textContent='Adres http:// veya https:// ile başlamalı';return}
  WATCH.ext=v;note.textContent='';$('watchFrame').setAttribute('src',v);$('wUrl').textContent=v;
});
/* ---- main render ---- */
function render(){
  renderLeft();renderPills();renderPause();
  fillLevel($('levelSel'));fillSel($('taskProjSel'),'Proje',Object.keys(S.projects));
  var pp=$('profProjSel'),pc=pp.value;pp.replaceChildren.apply(pp,[el('option',{value:''},'Proje: —')].concat(Object.keys(S.projects).map(function(n){return el('option',{value:n},'Proje: '+n)})));pp.value=pc;
  renderBoard();renderRight();renderSkills();
  Object.keys(S.projects).forEach(function(n){if(FILES[n]===undefined){FILES[n]=[];loadFiles(n)}});
  renderProjects();renderTeam();renderTeams();
  if($('dlg').open)renderDialog();
}
function sigOf(s){return JSON.stringify([s.settings,s.messages,s.tasks,s.locks,s.notes,s.profiles,s.skills,s.projects,s.teams,s.runs.map(function(r){return [r.id,r.status,r.output.length]}),s.running,s.managerBusy,Object.keys(s.agents).map(function(n){return [n,online0(s,s.agents[n])]}),s.displayName,s.version,projFilter,view,Object.keys(FILES).map(function(k){return FILES[k].length})])}
function online0(s,a){return s.now-Date.parse(a.lastSeen)<300000}
async function refresh(force){
  var s,t0=performance.now();
  try{s=await(await fetch('/api/state?panel=1')).json();lat=Math.round(performance.now()-t0)}catch(e){lat=null;$('conn').classList.add('bad');$('lat').textContent='—';$('connTxt').textContent='Bağlantı yok';return}
  $('conn').classList.remove('bad');$('lat').textContent=lat+'ms';$('connTxt').textContent='Bağlantı OK';
  S=s;var cpu=$('cpu');if(cpu)cpu.textContent=Math.round(s.cpu)+'% CPU';
  var sig=sigOf(s);if(!force&&sig===last)return;last=sig;render();
}
async function loadModels(force){try{var j=await(await fetch('/api/models'+(force?'?refresh=1':''))).json();MODELS={agy:j.agy||[],all:j.all||[],claude:j.claude||['haiku','sonnet','opus']};last='';if(S)refresh(true)}catch(e){}}

/* ---- events ---- */
$('projPick').addEventListener('change',function(e){projFilter=e.target.value;render()});
/* ---- mesaj alanı: üst ajana yaz, / ile komut ver ---- */
var CMDS=[['/yardim','',false,'komutları listeler'],['/durum','',false,'panonun özeti'],['/duraklat','[simdi]',false,'yeni iş başlatmayı durdurur'],['/devam','',false,'devam ettirir'],['/planla','<proje>',true,'projeyi üst ajana planlatır'],['/triyaj','',false,'engelli görevleri yeniden inceletir'],['/yeniden','<görev no>',true,'görevi yeniden açar'],['/not','<görev no> <metin>',true,'göreve not ekler'],['/model','<haiku|sonnet|opus>[-efor]',true,'üst ajan modeli ve eforu (ör. opus-high)'],['/dil','<tr|en>',true,'çıktı dili'],['/temizle','',false,'üst ajanın konuşma bağlamını sıfırlar'],['/compact','',false,'üst ajan özet yazar, bağlam temizlenir'],['/senkronla','[liste]',false,'Claude Code becerilerini (Figma vb.) kütüphaneye ekler']];
function cmdHintsRender(){
  var inp=$('msgForm').elements.text,box=$('cmdHints'),v=inp.value;
  if(v.charAt(0)!=='/'||v.indexOf(' ')>=0){box.style.display='none';return}
  var q=v.slice(1).toLowerCase(),rows=[];
  CMDS.filter(function(c){return c[0].slice(1).indexOf(q)===0}).forEach(function(c){rows.push(el('div',{onclick:function(){inp.value=c[2]?c[0]+' ':c[0];inp.focus();cmdHintsRender()}},el('b',{},c[0]+(c[1]?' '+c[1]:'')),el('span',{},c[3])))});
  Object.keys(S.skills).sort().filter(function(n){return (S.skills[n].description||'').indexOf(' reference: ')<0&&(q===''||n.toLowerCase().indexOf(q)>=0)}).slice(0,40).forEach(function(n){var k=S.skills[n];rows.push(el('div',{class:'sk',onclick:function(){inp.value='/'+n+' ';inp.focus();cmdHintsRender()}},el('b',{},'/'+n),el('span',{},'beceri · '+(k.description||'').slice(0,70))))});
  if(!rows.length){box.style.display='none';return}
  box.style.display='block';box.replaceChildren.apply(box,rows);
}
/* ---- sesle yaz: düğmeye tıkla, konuş, tekrar tıkla. Metin kutuya yazılır, kendiliğinden gönderilmez. ---- */
/* Türkçe dinleme İngilizce terimleri Türkçe yazar (komit, puş, merc...). Bu sözlük onları geri çevirir: önce tam eşleşme, sonra kısa yazım farkına göre yakın eşleşme. */
var MIC_TERMS={commit:['komit','kommit','kombit','komet','kamit'],push:['pus','puc'],pull:[],merge:['merc','merç','mörc','mörç','merj'],branch:['bransh','branc','branş','bransi','brenc'],build:['bild'],deploy:['diploy','deploi'],test:['tes'],review:['rivyu','rivju','riviu'],log:['lok'],skill:['iskil','skil'],task:['taks'],worker:['vorker'],git:['gıt','gid'],rebase:['ribeys','ribez'],diff:['dif'],stash:['stes','staş'],checkout:['cekaut','çekaut'],reset:['riset','rizet'],pipeline:['paypayn'],localhost:['lokalhost']};
function micFold(t){return t.toLowerCase().replace(/ı/g,'i').replace(/ş/g,'s').replace(/ç/g,'c').replace(/ğ/g,'g').replace(/ö/g,'o').replace(/ü/g,'u')}
function micDist(a,b){var p=[],i,j;for(j=0;j<=b.length;j++)p[j]=j;for(i=1;i<=a.length;i++){var prev=p[0];p[0]=i;for(j=1;j<=b.length;j++){var tmp=p[j];p[j]=a[i-1]===b[j-1]?prev:1+Math.min(prev,p[j],p[j-1]);prev=tmp}}return p[b.length]}
function micFix(text){
  var lookup={};Object.keys(MIC_TERMS).forEach(function(k){lookup[micFold(k)]=k;MIC_TERMS[k].forEach(function(v){lookup[micFold(v)]=k})});
  var canon=Object.keys(MIC_TERMS).map(micFold);
  var fixed=text.split(' ').map(function(tok){
    var m=/^(.*?)([.,!?;:]*)$/.exec(tok),w=m[1],tail=m[2];if(!w)return tok;
    var f=micFold(w);
    if(lookup[f])return lookup[f]+tail;
    if(f.length>=6){var lim=f.length>=7?2:1,best=null,bd=lim+1;canon.forEach(function(c){var d=micDist(f,c);if(d<bd){bd=d;best=c}});if(best)return lookup[best]+tail}
    return tok;
  }).join(' ');
  return micPunct(fixed);
}
/* Sözlü noktalama: "nokta", "virgül", "soru işareti"... işarete çevrilir; cümle sonundan sonra büyük harfle devam edilir. Uzun ifadeler önce denenir. */
var MIC_PUNCT=[['noktali virgul',';','end'],['iki nokta ust uste',':','end'],['iki nokta',':','end'],['uc nokta','...','end'],['soru isareti','?','end'],['unlem isareti','!','end'],['virgul',',','end'],['nokta','.','end'],['tirnak ac','"','open'],['tirnak kapat','"','end'],['parantez ac','(','open'],['parantez kapat',')','end']];
function micPunct(text){
  var toks=text.split(' ').filter(function(t){return t}),out=[],open='',cap=false,i=0;
  function bare(t){return micFold(t).replace(/[.,!?;:]+$/,'')}
  while(i<toks.length){
    var hit=null;
    for(var k=0;k<MIC_PUNCT.length&&!hit;k++){var ws=MIC_PUNCT[k][0].split(' ');if(i+ws.length>toks.length)continue;var ok=true;for(var j=0;j<ws.length;j++)if(bare(toks[i+j])!==ws[j]){ok=false;break}if(ok)hit={n:ws.length,sym:MIC_PUNCT[k][1],kind:MIC_PUNCT[k][2]}}
    if(hit){
      if(hit.kind==='open')open+=hit.sym;
      else if(out.length)out[out.length-1]=out[out.length-1].replace(/[.,!?;:]+$/,'')+hit.sym;
      else out.push(hit.sym);
      if(hit.sym==='.'||hit.sym==='?'||hit.sym==='!'||hit.sym==='...')cap=true;
      i+=hit.n;continue;
    }
    var w=toks[i];if(cap){w=w.charAt(0).toLocaleUpperCase('tr-TR')+w.slice(1);cap=false}
    out.push(open+w);open='';i++;
  }
  if(open)out.push(open);
  return out.join(' ');
}
(function(){
  /* Önce yerel Whisper (stt/server.py): konuşurken ~1,5 sn'de bir o anki cümle hızlı modda çözülüp kutuya yazılır (ara metin);
     ~0,7 sn sessizlikte cümle kesinleşir (tam kalite) ve yeni parça başlar. Whisper yoksa ya da hata verirse tarayıcının kendi tanıması kullanılır. */
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition,btn=$('micBtn'),inp=$('msgForm').elements.text;
  var canRec=!!(navigator.mediaDevices&&window.MediaRecorder),whisper=false;
  if(SR)btn.hidden=false;
  if(canRec)fetch('/api/stt?warm=1').then(function(r){return r.json()}).then(function(j){whisper=!!j.available;if(whisper){btn.hidden=false;setOn(false)}}).catch(function(){});
  var rec=null,base='',done='',dropped=false,wStop=null,busy=false,PH=inp.placeholder;
  var PAUSE_MS=700,INTERIM_MS=1500,MAX_SEG_MS=25000;
  function setOn(on){btn.setAttribute('aria-pressed',on?'true':'false');btn.title=on?'Dinleniyor… bitirmek için tıklayın':(whisper?'Sesle yaz (Whisper)':'Sesle yaz');btn.setAttribute('aria-label',on?'Dinlemeyi bitir':'Sesle yaz')}
  function stopMic(){dropped=true;if(rec)rec.stop();if(wStop)wStop()}
  window.micStop=stopMic;
  function startBase(){dropped=false;done='';base=inp.value;if(base&&base.slice(-1)!==' ')base+=' '}
  async function startWhisper(){
    var stream;
    try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}})}
    catch(err){toast('Mikrofon izni verilmedi');return}
    startBase();
    var type=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/webm'].filter(function(t){return MediaRecorder.isTypeSupported(t)})[0]||'';
    var AC=window.AudioContext||window.webkitAudioContext,ctx=new AC(),an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(stream).connect(an);
    var pcm=new Float32Array(an.fftSize),floor=0.004,segs=[],cur=null,live=true,interimBusy=false,failed=false,timer;
    function render(){if(dropped)return;inp.value=base+micFix(segs.map(function(g){return g.text}).filter(function(t){return t}).join(' '));cmdHintsRender()}
    function post(g,fast){
      return fetch('/api/transcribe'+(fast?'?interim=1':''),{method:'POST',headers:{'Content-Type':g.mime},body:new Blob(g.chunks,{type:g.mime})})
        .then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error(j.error||String(r.status));return (j.text||'').trim()})});
    }
    function fail(err){if(failed)return;failed=true;whisper=false;toast('Whisper çalışmadı ('+err.message+'). Tarayıcı tanımasına geçildi, tekrar deneyin.');end()}
    function newSeg(){
      var g={chunks:[],text:'',final:false,speech:false,quietSince:0,start:Date.now(),lastInterim:Date.now()};
      g.rec=new MediaRecorder(stream,type?{mimeType:type}:undefined);g.mime=(g.rec.mimeType||type||'audio/webm').split(';')[0];
      g.rec.ondataavailable=function(ev){if(ev.data&&ev.data.size)g.chunks.push(ev.data)};
      g.rec.onstop=function(){finalize(g)};
      g.rec.start(250);segs.push(g);return g;
    }
    function finalize(g){
      if(!g.speech||dropped||failed||!g.chunks.length){g.final=true;if(!g.speech)g.text='';checkDone();return}
      post(g,false).then(function(t){g.text=t}).catch(fail).then(function(){g.final=true;render();checkDone()});
    }
    function checkDone(){
      if(live||!segs.every(function(g){return g.final}))return;
      busy=false;btn.disabled=false;inp.placeholder=PH;inp.focus();cmdHintsRender();
    }
    function cut(){var old=cur;cur=newSeg();if(old.rec.state!=='inactive')old.rec.stop()}
    function tick(){
      if(!live)return;
      an.getFloatTimeDomainData(pcm);var sum=0;for(var i=0;i<pcm.length;i++)sum+=pcm[i]*pcm[i];
      var rms=Math.sqrt(sum/pcm.length),now=Date.now(),loud=rms>Math.max(0.012,floor*3);
      if(!loud)floor=floor*0.95+rms*0.05;
      if(loud){cur.speech=true;cur.quietSince=0}else if(cur.speech&&!cur.quietSince)cur.quietSince=now;
      if(cur.speech&&((cur.quietSince&&now-cur.quietSince>=PAUSE_MS)||now-cur.start>=MAX_SEG_MS)){cut();return}
      if(cur.speech&&!interimBusy&&now-cur.lastInterim>=INTERIM_MS&&cur.chunks.length){
        var g=cur;g.lastInterim=now;interimBusy=true;
        post(g,true).then(function(t){if(!g.final&&t){g.text=t;render()}}).catch(function(){}).then(function(){interimBusy=false});
      }
    }
    function end(){
      if(!live)return;live=false;wStop=null;clearInterval(timer);setOn(false);
      if(cur&&cur.rec.state!=='inactive')cur.rec.stop();
      stream.getTracks().forEach(function(t){t.stop()});ctx.close().catch(function(){});
      if(!dropped&&!failed&&segs.some(function(g){return !g.final})){busy=true;btn.disabled=true;inp.placeholder='Çözümleniyor…'}
      checkDone();
    }
    wStop=end;cur=newSeg();timer=setInterval(tick,100);setOn(true);
  }
  btn.addEventListener('click',function(){
    if(busy)return;
    if(wStop){wStop();return}
    if(rec){stopMic();return}
    if(whisper){startWhisper();return}
    if(!SR){toast('Ses tanıma kullanılamıyor');return}
    startBase();
    rec=new SR();rec.lang='tr-TR';rec.interimResults=true;rec.continuous=true;
    rec.onresult=function(ev){
      if(dropped)return;
      var interim='';
      for(var i=ev.resultIndex;i<ev.results.length;i++){var r=ev.results[i];if(r.isFinal)done+=r[0].transcript;else interim+=r[0].transcript}
      inp.value=base+micFix(done+interim);cmdHintsRender();
    };
    rec.onerror=function(ev){
      if(ev.error==='no-speech'||ev.error==='aborted')return;
      if(ev.error==='not-allowed'||ev.error==='service-not-allowed')toast('Mikrofon izni verilmedi');
      else toast('Ses tanınamadı: '+ev.error);
    };
    rec.onend=function(){rec=null;setOn(false);inp.focus();cmdHintsRender()};
    try{rec.start();setOn(true)}catch(err){rec=null;toast('Ses tanıma başlatılamadı')}
  });
})();
$('msgForm').addEventListener('submit',function(e){
  e.preventDefault();var inp=e.target.elements.text,t=inp.value.trim();
  if(window.micStop)window.micStop();
  if(!t)return;inp.value='';cmdHintsRender();
  if(t.charAt(0)==='/')api('/api/command',{text:t},true);else api('/api/message',{to:'manager',text:t},true);
});
$('msgForm').elements.text.addEventListener('input',cmdHintsRender);
$('taskForm').addEventListener('submit',function(e){e.preventDefault();var f=new FormData(e.target);api('/api/task',{title:f.get('title'),description:f.get('description'),level:f.get('level'),project:f.get('project')||projFilter},true);e.target.elements.title.value='';e.target.elements.description.value=''});
$('profForm').addEventListener('submit',async function(e){e.preventDefault();var f=e.target;var r=await api('/api/profile',{name:f.name.value,model:f.model.value,project:f.project.value,enabled:f.enabled.checked,skills:[],extraInstructions:f.extraInstructions.value});if(r)clearProfile()});
$('profClear').addEventListener('click',clearProfile);
$('skillFile').addEventListener('change',function(e){var file=e.target.files[0];if(!file)return;var rd=new FileReader();rd.onload=function(){$('skillForm').content.value=String(rd.result).slice(0,120000);if(!$('skillForm').name.value)$('skillForm').name.value=file.name.replace(/[.][^.]*$/,'').slice(0,60)};rd.readAsText(file)});
$('skillForm').addEventListener('submit',async function(e){e.preventDefault();var f=e.target;var r=await api('/api/skill',{name:f.name.value,description:f.description.value,content:f.content.value,global:f.global.checked});if(r){f.reset();$('skillFile').value=''}});
$('skillSearch').addEventListener('input',function(e){skillQuery=e.target.value;skillLimit=48;renderSkills()});
$('skillMore').addEventListener('click',function(){skillLimit+=48;renderSkills()});
$('skillSync').addEventListener('click',async function(){var b=$('skillSync');b.disabled=true;var r=await api('/api/skills/sync',{},true);b.disabled=false;if(r)toast(r.added.length?r.added.length+' beceri eklendi':'Yeni beceri yok')});
$('skillApplied').addEventListener('change',function(){skillLimit=48;renderSkills()});
$('projForm').addEventListener('submit',async function(e){e.preventDefault();var f=e.target;var r=await api('/api/project',{name:f.name.value,path:f.path.value});if(r)f.reset()});
function setRight(open){$('app').classList.toggle('noright',!open);try{localStorage.setItem('rightOpen',open?'1':'0')}catch(e){}}
$('pauseBtn').addEventListener('click',function(){
  if(S.settings.paused){api('/api/resume',{},true).then(function(r){if(r)toast('Devam edildi')});return}
  var act=runsActive();
  if(!act.length){api('/api/pause',{mode:'finish'},true).then(function(r){if(r)toast('Duraklatıldı')});return}
  var d=$('setupDlg');
  fill(d,el('h2',{},'Duraklat'),el('p',{class:'meta'},act.length+' iş şu an çalışıyor. Ne yapılsın? Duraklatınca yeni iş, inceleme veya plan başlamaz; Devam et dediğinizde kaldığı yerden sürer.'),
    el('div',{class:'acts'},
      el('button',{class:'btn pri',onclick:function(){d.close();api('/api/pause',{mode:'finish'},true).then(function(r){if(r)toast('Duraklatıldı')})}},'Çalışanlar bitsin, yenisi başlamasın (önerilen)'),
      el('button',{class:'btn bad',onclick:function(){d.close();api('/api/pause',{mode:'now'},true).then(function(r){if(r)toast('Duraklatıldı, çalışanlar durduruldu')})}},'Şimdi durdur (çalışanlar yapılacaklara döner)'),
      el('button',{class:'btn',onclick:function(){d.close()}},'Vazgeç')));
  d.showModal();
});
$('msgToggle').addEventListener('click',function(){setRight($('app').classList.contains('noright'))});
(function(){var v=null;try{v=localStorage.getItem('rightOpen')}catch(e){}setRight(v===null?window.innerWidth>=1500:v==='1')})();
$('gear').addEventListener('click',async function(){if(!confirm('Sunucu durdurulsun mu? Çalışan ajanlar da durur. Yeniden açmak için masaüstü kısayolunu kullanın.'))return;try{await fetch('/api/shutdown',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})}catch(e){}document.body.replaceChildren(el('div',{style:'padding:48px;font:500 14px var(--sans);color:#e6edf3'},'Sunucu durduruldu. Bu pencereyi kapatabilirsiniz.'))});
window.addEventListener('pagehide',function(){try{navigator.sendBeacon('/api/viewer/bye',new Blob(['{}'],{type:'application/json'}))}catch(e){}});
renderNav();loadModels();refresh(true);setInterval(refresh,1500);
</script></body></html>`;
