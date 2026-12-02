import*as f from"node:fs";
let{MAKEFUN_INPUT_DIR:I="/input",MAKEFUN_OUTPUT_DIR:O="/output"}=process.env,m;
let E=c=>({e:c}),FI=x=>isFinite(x)?x:E(U),K=(r,c)=>String.fromCharCode(65+c)+(r+1);
let A="#VALUE!",J="#N/A",L="#REF!",U="#NUM!",G="#DIV/0!",S="#NAME?";
let C={},F={},VL={},CY={},s="",i=0;
let N=v=>v==null?0:typeof v=="number"?v:typeof v=="boolean"?+v:typeof v=="string"?(m=/^([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)(%)?$/.exec(v.trim()))?+m[1]*(m[4]?0.01:1):E(A):v;
let T=v=>v==null?"":typeof v=="string"?v:typeof v=="boolean"?v?"TRUE":"FALSE":typeof v=="number"?+v.toPrecision(15)+"":v;
let B=v=>v==null?false:typeof v=="boolean"?v:typeof v=="number"?v!=0:typeof v=="string"?(v=v.toLowerCase())=="true"?true:v=="false"?false:E(A):v;
let RK=v=>typeof v=="number"?0:typeof v=="string"?1:2;
let CC=(a,b)=>{let x=RK(a),y=RK(b);if(x!=y)return x<y?-1:1;if(x==1)a=a.toLowerCase(),b=b.toLowerCase();return(a>b)-(a<b)};
let CP=(o,a,b)=>{if(a==null)a=b==null?0:[0,"",false][RK(b)];if(b==null)b=[0,"",false][RK(a)];let c=CC(a,b);return o=="="?c==0:o=="<>"?c!=0:c*(o[0]=="<"?1:-1)<(o[1]=="="?1:0)};
let LK=(v,r,c,h,w,t)=>{let x=-1;for(let j=0;j<h*w;j++){if(typeof(m=val(K(r+(j/w|0),c+j%w)))!=typeof v)continue;let d=CC(m,v);if(t==0){if(!d)return j}else{if(t==1?d>0:d<0)break;x=j}}return x};
let sk=()=>{while(s[i]==" ")i++};
let P={"=":1,"<>":1,"<":1,">":1,"<=":1,">=":1,"&":2,"+":3,"-":3,"*":4,"/":4,"^":5};
let EX=(p=0)=>{let l=PF();for(;;){sk();let o=s.slice(i,i+2),pr=P[o]||P[o=o[0]];if(!pr||pr<p)break;i+=o.length;let r=EX(pr+1);l=[o,l,r]}return l};
let PF=()=>{sk();if(s[i]=="-"){i++;return["-",0,PF()]}if(s[i]=="+"){i++;return PF()}let n=PR();while(sk(),s[i]=="%"){i++;n=["/",n,100]}return n};
let WD=()=>{m=s.slice(i).match(/^[A-Z0-9$]+/i);i+=m[0].length;return m[0].toUpperCase()};
let RF=w=>{w=w.replace(/\$/g,"");return/^[A-Z][1-9]\d{0,2}$/.test(w)?[+w.slice(1)-1,w.charCodeAt(0)-65]:0};
let PR=()=>{sk();let c=s[i];
 if(c=='"'){m=/^"(([^"]|"")*)"/.exec(s.slice(i));i+=m[0].length;return["s",m[1].replace(/""/g,'"')]}
 if(c=="("){i++;m=EX();s[i]==")"&&i++;return m}
 if(c>="0"&&c<="9"){m=/^\d+(\.\d+)?/.exec(s.slice(i));i+=m[0].length;return+m[0]}
 if(c&&/[A-Za-z$]/.test(c)){
  let w=WD();sk();
  if(s[i]=="("){let a=[];i++;sk();while(s[i]!=")"){a.push(EX());s[i]==","&&i++;sk()}i++;return["c",w,a]}
  let q=RF(w);
  if(q){if(s[i]==":"){i++;sk();let q2=RF(WD());return["g",Math.min(q[0],q2[0]),Math.min(q[1],q2[1]),Math.max(q[0],q2[0]),Math.max(q[1],q2[1])]}return["r",q[0],q[1]]}
  return w=="TRUE"?true:w=="FALSE"?false:["w"]}
 return["w"]};
let ev=n=>{if(!n?.length)return n;let t=n[0];
 if(t=="s"||t=="w")return t=="s"?n[1]:E(S);
 if(t=="r")return val(K(n[1],n[2]));
 if(t=="g")return E(A);
 if(t=="c")return FN(n[1],n[2]);
 let a=ev(n[1]);if(a?.e)return a;
 if(P[t]<3){if((m=ev(n[2]))?.e)return m;return t=="&"?T(a)+T(m):CP(t,a,m)}
 a=N(a);if(a?.e)return a;if((m=ev(n[2]))?.e)return m;if((m=N(m)).e)return m;
 if("+-*/".includes(t))return t=="/"?m==0?E(G):FI(a/m):FI(t=="+"?a+m:t=="-"?a-m:a*m);
 if(!a)return m?m<0?E(G):0:E(U);
 return FI(a**m)};
let val=k=>VL[k]??(VL[k]=CY[k]?E("#CIRC!"):F[k]?ev(F[k]):C[k]);
let GR=(n,o)=>{if(!n?.pop)return;let g=TB(n);if(g){for(let j=0;j<g[2]*g[3];j++){let k=K(g[0]+(j/g[3]|0),g[1]+j%g[3]);F[k]&&o.add(k)}return}n.forEach(x=>GR(x,o))};
let FV=v=>v==null?"0":v?.e||(typeof v=="number"?""+v:typeof v=="string"?JSON.stringify(v):v?"TRUE":"FALSE");
let TB=t=>(t[0]=="r"||t[0]=="g")?[t[1],t[2],1+t[3]-t[1]||1,1+t[4]-t[2]||1]:0;
let NI=(a,j,d)=>a.length<=j?d:(m=N(m=ev(a[j]))).e?m:Math.trunc(m);
let IT=(a,f)=>{for(let n of a){let g=TB(n);if(g){let e=0;for(let j=0;j<g[2]*g[3]&&!e;j++)e=f(val(K(g[0]+(j/g[3]|0),g[1]+j%g[3])),1);if(e)return e;continue}let e=f(ev(n),0);if(e)return e}};
let AC={IF:23,VLOOKUP:34,INDEX:23,MATCH:23,LEFT:12,RIGHT:12,LEN:11,DATE:33,YEAR:11,MONTH:11,DAY:11};
let FN=(nm,a)=>{
 let q=AC[nm];if(q&&(a.length<(q/10|0)||a.length>q%10))return E(A);
 if("SUMAVERAGEMINMAX".includes(nm)){let s=0,c=0,mn=1/0,mx=-1/0;let e=IT(a,(v,rf)=>{if(v?.e)return v;if(!rf&&(v=N(v)).e)return v;if(!RK(v)){s+=v;c++;if(v<mn)mn=v;if(v>mx)mx=v}});if(e)return e;return nm=="SUM"?FI(s):nm=="AVERAGE"?c?FI(s/c):E(G):c?nm=="MIN"?mn:mx:0}
 if(nm=="COUNT"){let c=0;IT(a,(v,rf)=>{if(v==null||v.e)return;if(rf?!RK(v):RK(v)!=1||!N(v).e)c++});return c}
 if(nm=="CONCAT"){let t="",e=IT(a,v=>{if(v?.e)return v;t+=T(v)});if(e)return e;return t}
 if(nm=="IF"){if((m=ev(a[0]))?.e)return m;if((m=B(m)).e)return m;return m?ev(a[1]):a.length>2?ev(a[2]):false}
 if(nm=="VLOOKUP"){let v=ev(a[0]);if(v?.e)return v;if(v==null)return E(J);let g=TB(a[1]);if(!g)return E(A);let[r1,c1,h,w]=g,col=NI(a,2);if(col?.e)return col;let ap=a.length>3?B(ev(a[3])):true;if(ap?.e)return ap;if(col<1||col>w)return E(col<1?A:L);let x=LK(v,r1,c1,h,1,ap?1:0);if(x<0)return E(J);return val(K(r1+x,c1+col-1))}
 if(nm=="INDEX"){let g=TB(a[0]);if(!g)return E(A);let[r1,c1,h,w]=g,row=NI(a,1);if(row?.e)return row;let cl=NI(a,2,1);if(cl?.e)return cl;if(a.length==2&&h==1&&w>1){cl=row;row=1}if(row<1||cl<1||row>h||cl>w)return E(row<1||cl<1?A:L);return val(K(r1+row-1,c1+cl-1))}
 if(nm=="MATCH"){let v=ev(a[0]);if(v?.e)return v;if(v==null)return E(J);let g=TB(a[1]);if(!g)return E(A);let[r1,c1,h,w]=g,ty=NI(a,2,1);if(ty?.e)return ty;if(h>1&&w>1)return E(J);let x=LK(v,r1,c1,h,w,Math.sign(ty));if(x<0)return E(J);return x+1}
 if("LEFTRIGHT".includes(nm)){if((m=ev(a[0]))?.e)return m;let t=T(m),n=NI(a,1,1);if(n?.e)return n;return n<0?E(A):nm=="LEFT"?t.slice(0,n):n?t.slice(-n):""}
 if(nm=="LEN"){return(m=ev(a[0]))?.e?m:T(m).length}
 if(nm=="DATE"){let y=NI(a,0),mo=NI(a,1),d=NI(a,2);if(y?.e)return y;if(mo?.e)return mo;if(d?.e)return d;if(y<1900||y>9999)return E(U);let sr=Date.UTC(y,mo-1,d)/864e5+25569;return sr<61||sr>2958465?E(U):sr}
 if("YEARMONTHDAY".includes(nm)){if((m=ev(a[0]))?.e)return m;if((m=N(m)).e)return m;m=Math.floor(m);if(m<61||m>2958465)return E(U);let d=new Date((m-25569)*864e5);return nm=="YEAR"?d.getUTCFullYear():nm=="MONTH"?d.getUTCMonth()+1:d.getUTCDate()}
 return E(S)};
for(let id of f.readdirSync(I)){C={};F={};VL={};CY={};
 let tx=f.readFileSync(I+"/"+id+"/workbook.txt","utf8");
 for(let ln of tx.split("\n")){if(!ln)continue;let[k,ct]=ln.split("\t");
  if(ct[0]=="="){F[k]=ct.slice(1)}else C[k]=ct[0]=="'"?ct.slice(1):ct=="TRUE"?true:ct=="FALSE"?false:/^-?\d+(\.\d+)?$/.test(ct)?+ct:ct}
 for(let k in F)F[k]=(s=F[k],i=0,EX());
 let AJ={};for(let k in F){let o=new Set();GR(F[k],o);AJ[k]=o}
 for(let k in F){let st=[...AJ[k]],sn={};while(st.length){let n=st.pop();if(n==k){CY[k]=1;break}sn[n]||(sn[n]=1,st.push(...AJ[n]))}}
 let ou="";for(let k in F)ou+=k+"\t"+FV(val(k))+"\n";
 f.mkdirSync(O+"/"+id,{recursive:true});
 f.writeFileSync(O+"/"+id+"/values.txt",ou)}
