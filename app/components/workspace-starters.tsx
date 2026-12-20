'use client';
import {teamExamples,preferredTeam,teamPreferenceKey} from '@/lib/workspaces/team-examples';
import {useEffect,useRef,useState} from 'react';
import {motion,useReducedMotion} from 'motion/react';
import {ArrowUpRight} from 'lucide-react';

const options=[
  ['Upcoming renewals','Next 15 days · Over ₹20k','Show motor policies expiring in the next 15 days above ₹20,000.'],
  ['High-value claims','This month by branch','Show high-value claims reported this month by branch.'],
  ['Pending endorsements','Grouped by type','Show pending endorsements grouped by type.'],
  ['Policy portfolio','Active policies by product','Show the active policy portfolio by product.'],
];

export function WorkspaceEmblem(){
  const ref=useRef<SVGSVGElement>(null);
  const reduced=useReducedMotion();
  useEffect(()=>{
    const node=ref.current;
    if(!node || reduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    let disposed=false;
    let stop:(()=>void)|undefined;
    void import('animejs').then(({animate,stagger})=>{
      if(disposed)return;
      const entrance=animate(node.querySelectorAll('g'),{
        translateY:[-14,0],opacity:[0.35,1],delay:stagger(75),duration:640,ease:'out(4)',
      });
      stop=()=>entrance.revert();
    }).catch(()=>{/* Keep the static emblem if animation is unavailable. */});
    return ()=>{disposed=true;stop?.();};
  },[reduced]);
  return <svg className="workspace-emblem" aria-hidden="true" ref={ref} viewBox="0 0 84 82">
    <defs>
      <linearGradient id="leaf-face" x2=".85" y2="1"><stop stopColor="#e4ff96"/><stop offset="1" stopColor="#a1e547"/></linearGradient>
      <linearGradient id="leaf-mid" x2="1" y2=".3"><stop stopColor="#448c59"/><stop offset="1" stopColor="#81c43e"/></linearGradient>
    </defs>
    {([['#144735',22],['url(#leaf-mid)',11],['url(#leaf-face)',0]] as const).map(([fill,y])=>
      <g key={fill}><path transform={'translate(0 '+y+')'} d="M8 31 Q2 27 9 23 L36 9 Q42 6 48 9 L75 23 Q82 27 76 31 L48 46 Q42 49 36 46Z" fill={fill} stroke="#fff" strokeOpacity=".58"/></g>)}
    <path fill="#214b29" d="M42 17 Q43 26 55 27 Q43 28 42 37 Q41 28 29 27 Q41 26 42 17Z"/>
  </svg>;
}

function Miniature({index}:{index:number}){
  return <svg aria-hidden="true" viewBox="0 0 84 42" fill="none">
    {index===0 && [10,16,12,24,19,31,37].map((h,i)=><rect key={i} x={2+i*12} y={40-h} width="8" height={h} rx="2.5" fill="currentColor" opacity={.24+i*.125}/>)}
    {index===1 && <>
      <path d="M2 35L16 27L27 31L42 16L54 22L76 6V41H2Z" fill="currentColor" opacity=".12"/>
      <path d="M2 35L16 27L27 31L42 16L54 22L76 6" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
      <circle cx="76" cy="6" r="5" fill="currentColor" stroke="#fff" strokeWidth="2"/>
    </>}
    {index===2 && [60,40,70,51].map((w,i)=><g key={i} fill="currentColor"><circle cx="4" cy={6+i*10} r="3"/><rect x="12" y={3+i*10} width={w} height="6" rx="3" opacity={.92-.18*i}/></g>)}
    {index===3 && <g stroke="currentColor" strokeWidth="9"><circle cx="22" cy="21" r="16" opacity=".22"/><circle cx="22" cy="21" r="16" strokeDasharray="58 44" transform="rotate(-90 22 21)"/><circle cx="22" cy="21" r="16" strokeDasharray="19 84" transform="rotate(132 22 21)" opacity=".55"/></g>}
  </svg>;
}

export function WorkspaceStarters({choose,disabled}:{choose:(prompt:string)=>void;disabled:boolean}){
  const reduced=useReducedMotion();
  const [teams,setTeams]=useState(process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true");
  const [favorite,setFavorite]=useState(()=>{
    if(typeof window==='undefined'||!teams)return '';
    try{return preferredTeam(sessionStorage.getItem(teamPreferenceKey))?.[0]??'';}catch{return '';}
  });
  const pinned=preferredTeam(favorite);
  const choices=teams ? (pinned ? [pinned,...teamExamples.filter(item=>item!==pinned)] : teamExamples) : options;
  return <section className="starters" aria-label="Prompt suggestions">
    <h3>{teams ? 'One portfolio · Four team views' : 'Start with an example'}</h3>
    {process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true" && <label style={{display:'block',marginBottom:14,fontSize:13}}>
      <input type="checkbox" checked={teams} disabled={disabled} onChange={e=>setTeams(e.target.checked)}/> Compare teams using the same active policies
    </label>}
    {teams && <label className="team-choice">Show first in this tab
      <select value={favorite} disabled={disabled} onChange={event=>{
        const value=event.target.value;
        setFavorite(value);
        try{
          if(value)sessionStorage.setItem(teamPreferenceKey,value);
          else sessionStorage.removeItem(teamPreferenceKey);
        }catch{ /* The current view still works without storage. */ }
      }}>
        <option value="">Default order</option>
        {teamExamples.map(([name])=><option key={name}>{name}</option>)}
      </select>
    </label>}
    <div>{choices.map(([title,subtitle,prompt],i)=>
      <motion.button key={title} disabled={disabled} aria-label={teams ? title+" · "+subtitle : title}
        initial={reduced?false:{opacity:0,y:8}} animate={{opacity:1,y:0}}
        transition={{duration:reduced?0:.32,delay:reduced?0:.05*i}}
        whileTap={reduced?undefined:{scale:.98}}
        onClick={()=>{choose(prompt);document.getElementById('workspace-prompt')?.focus();}}>
        <Miniature index={teams?teamExamples.findIndex(([name])=>name===title):i}/><ArrowUpRight size={16}/>
        <strong>{title}</strong><span>{subtitle}</span>
      </motion.button>
    )}</div>
  </section>;
}
