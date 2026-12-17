import { observeMatches, observeSize, subscribeMutations } from '@dsh-claude-style/engine/bus'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import type manifest from './rightbar-transition.manifest'
const RIGHTBAR_COLUMN_SELECTOR='[data-rightbar-col]'
const HIDDEN_TOOLBARS='[data-dsh-header-visibility="hidden"]'

export function install(_ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  let frame: HTMLElement | null = null, center: HTMLElement | null = null, rightbar: HTMLElement | null = null, side: HTMLElement | null = null;
  let stopFrameObserver: (() => void) | null = null, stopWidthObserver: (() => void) | null = null;
  const columns=observeMatches<HTMLElement>(RIGHTBAR_COLUMN_SELECTOR)
  const hiddenToolbars=observeMatches<HTMLElement>(HIDDEN_TOOLBARS)
  let previousCollapsed: boolean | null = null, previousAnimating = false, stableWidth = 0, retryTimer = 0, stopped = false;
  let active = false, activeDirection: '' | 'open' | 'close' = '', vt: ViewTransition | null = null, style: HTMLStyleElement | null = null, previousTransition = '', previousTransitionPriority = '', namedPanel: HTMLElement | null = null;
  let restoredPanels: HTMLElement[] = [];
  const PANEL='dsh-local-rightbar-panel';
  const SIDE='dsh-local-rightbar-side';
  const ROOT_VARS=['--dsh-local-rightbar-old-width','--dsh-local-rightbar-new-width','--dsh-local-rightbar-height','--dsh-local-rightbar-left','--dsh-local-rightbar-shift','--dsh-local-rightbar-panel-shift','--dsh-local-rightbar-bg'];

  function makeStyle(){
    if(style!==null)return;
    style=document.createElement('style');
    style.setAttribute('data-dsh-local-rightbar-vt','');
    style.textContent="::view-transition{pointer-events:none;background:var(--dsh-local-rightbar-bg,Canvas)}\nhtml[data-dsh-local-rightbar-snap] [data-dsh-header-visibility=hidden]{--dsh-header-controls-opacity:1!important}\n::view-transition-group(*),::view-transition-image-pair(*),::view-transition-old(*),::view-transition-new(*){pointer-events:none!important}\nhtml[data-dsh-local-rightbar-snap] [data-sidebar-right-panel],html[data-dsh-local-rightbar-snap] [data-sidebar-right-panel] [data-dockkit-host='dock'],html[data-dsh-local-rightbar-snap] [data-sidebar-right-panel] [data-dockkit-empty],html[data-dsh-local-rightbar-snap] [data-sidebar-right-panel] [data-dockkit-divider]{transition:none!important}\n::view-transition-group(root){animation:none!important}\n::view-transition-image-pair(root){animation:none!important}\n::view-transition-old(root){animation:dsh-local-rightbar-fade-out 150ms cubic-bezier(0.4,0,1,1) both!important}\n::view-transition-new(root){animation:dsh-local-rightbar-fade-in 160ms cubic-bezier(0,0,0.2,1) 110ms both!important}\n@keyframes dsh-local-rightbar-fade-out{from{opacity:1;transform:none}to{opacity:0;transform:translateX(var(--dsh-local-rightbar-shift))}}\n@keyframes dsh-local-rightbar-fade-in{from{opacity:0;transform:translateX(22px) scale(.985)}to{opacity:1;transform:none}}\n::view-transition-group(dsh-local-rightbar-panel){animation:none!important;overflow:visible;z-index:2}\n::view-transition-image-pair(dsh-local-rightbar-panel){animation:none!important}\n::view-transition-old(dsh-local-rightbar-panel){display:none!important}\n::view-transition-new(dsh-local-rightbar-panel){animation:dsh-local-rightbar-slide 300ms cubic-bezier(0.4,0,0.2,1) both!important;width:100%;height:100%;object-fit:fill;align-self:start}\n@keyframes dsh-local-rightbar-slide{from{transform:translateX(var(--dsh-local-rightbar-panel-shift))}to{transform:none}}\nhtml[data-dsh-local-rightbar-direction=close]::view-transition-old(root){animation:dsh-local-rightbar-fade-back 150ms cubic-bezier(0.4,0,1,1) both!important}\nhtml[data-dsh-local-rightbar-direction=close]::view-transition-old(dsh-local-rightbar-panel){display:block!important;animation:dsh-local-rightbar-slide-out 300ms cubic-bezier(0.4,0,0.2,1) both!important;width:100%;height:100%;object-fit:fill;align-self:start}\nhtml[data-dsh-local-rightbar-direction=close]::view-transition-new(dsh-local-rightbar-panel){display:none!important}\n@keyframes dsh-local-rightbar-fade-back{from{opacity:1;transform:none}to{opacity:0;transform:translateX(-22px) scale(.985)}}\n@keyframes dsh-local-rightbar-slide-out{from{transform:none}to{transform:translateX(var(--dsh-local-rightbar-panel-shift))}}\n::view-transition-group(dsh-local-rightbar-side){animation:none!important}\n::view-transition-image-pair(dsh-local-rightbar-side){animation:none!important}\n::view-transition-old(dsh-local-rightbar-side){animation:none!important;opacity:1!important}\n::view-transition-new(dsh-local-rightbar-side){display:none!important}";
    document.head.appendChild(style);
  }

  function restoreFrameTransition(){
    if(frame===null)return;
    if(previousTransition==='')frame.style.removeProperty('transition');
    else frame.style.setProperty('transition',previousTransition,previousTransitionPriority);
  }

  function releaseRestoredPanels(){
    if(frame!==null&&frame.hasAttribute('data-rightbar-collapsed')){
      for(const panel of restoredPanels)panel.removeAttribute('data-sidebar-right-open');
    }
    restoredPanels=[];
  }

  function clearMarkers(){
    document.documentElement.removeAttribute('data-dsh-local-rightbar-snap');
    document.documentElement.removeAttribute('data-dsh-local-rightbar-direction');
    releaseRestoredPanels();
    if(center!==null){center.style.removeProperty('view-transition-name');center.removeAttribute('data-dsh-local-rightbar-freeze');center.style.removeProperty('--dsh-local-rightbar-freeze-width');}
    if(rightbar!==null)rightbar.style.removeProperty('view-transition-name');
    if(namedPanel!==null){namedPanel.style.removeProperty('view-transition-name');namedPanel=null;}
    if(side!==null)side.style.removeProperty('view-transition-name');
    const rootStyle=document.documentElement.style;
    for(const name of ROOT_VARS)rootStyle.removeProperty(name);
  }

  function finish(){
    if(!active)return;
    active=false;
    activeDirection='';
    const current=vt;
    vt=null;
    if(current!==null){try{current.skipTransition();}catch(_){}}
    clearMarkers();
    restoreFrameTransition();
    previousTransition='';previousTransitionPriority='';
    if(style!==null){style.remove();style=null;}
    if(frame!==null&&center!==null&&rightbar!==null&&center.isConnected){
      if(frame.hasAttribute('data-animating'))frame.dispatchEvent(new TransitionEvent('transitionend',{bubbles:true,propertyName:'grid-template-columns'}));
      for(const panel of rightbar.querySelectorAll('[data-sidebar-right-opening]'))panel.dispatchEvent(new TransitionEvent('transitionend',{bubbles:true,propertyName:'transform'}));
      requestAnimationFrame(()=>{if(!stopped&&center!==null&&center.isConnected){const width=center.getBoundingClientRect().width;if(width>0)stableWidth=width;}});
    }
  }

  function arm(direction: 'open' | 'close'): boolean {
    if(active||center===null||rightbar===null||frame===null)return false;
    const frameEl=frame;
    const centerEl=center;
    const rightbarEl=rightbar;
    if(!(stableWidth>1)||matchMedia('(prefers-reduced-motion: reduce)').matches)return false;
    if(frameEl.hasAttribute('data-rightbar-fullscreen')||frameEl.hasAttribute('data-rightbar-instant'))return false;
    if(typeof document.startViewTransition!=='function')return false;
    makeStyle();
    if(side!==null)side.style.viewTransitionName=SIDE;
    centerEl.style.setProperty('--dsh-local-rightbar-freeze-width',stableWidth+'px');
    centerEl.setAttribute('data-dsh-local-rightbar-freeze','');
    if(direction==='close'){
      document.documentElement.setAttribute('data-dsh-local-rightbar-snap','pre');
      for(const panel of rightbarEl.querySelectorAll<HTMLElement>('[data-sidebar-right-panel]')){
        if(panel.getClientRects().length===0)continue;
        if(!panel.hasAttribute('data-sidebar-right-open')){panel.setAttribute('data-sidebar-right-open','');restoredPanels.push(panel);}
        if(namedPanel===null){namedPanel=panel;panel.style.viewTransitionName=PANEL;}
      }
    }
    function abort(){
      clearMarkers();
      if(style!==null){style.remove();style=null;}
      restoreFrameTransition();
      return false;
    }
    if(direction==='close'&&namedPanel===null)return abort();
    const rect=centerEl.getBoundingClientRect();
    const probe=document.createElement('div');
    probe.style.cssText='display:grid;position:absolute;left:-100000px;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;padding:0;border:0';
    probe.style.width=frameEl.getBoundingClientRect().width+'px';
    probe.style.gridTemplateColumns=frameEl.style.getPropertyValue('grid-template-columns');
    document.body.appendChild(probe);
    const resolved=getComputedStyle(probe).gridTemplateColumns.split(' ');
    probe.remove();
    if(resolved.length!==3)return abort();
    const newWidth=Number.parseFloat(resolved[1]);
    const newLeft=frameEl.getBoundingClientRect().left+Number.parseFloat(resolved[0]);
    const opening=direction==='open';
    if(!(newWidth>1)||rect.height<1||Math.abs(rect.left-newLeft)>1)return abort();
    if(opening?! (newWidth<stableWidth-1):!(newWidth>stableWidth+1))return abort();
    const shift=opening?-Math.min(36,(stableWidth-newWidth)*0.125):Math.min(36,(newWidth-stableWidth)*0.125);
    const panelShift=Math.abs(stableWidth-newWidth);
    previousTransition=frameEl.style.getPropertyValue('transition');
    previousTransitionPriority=frameEl.style.getPropertyPriority('transition');
    const rootStyle=document.documentElement.style;
    rootStyle.setProperty('--dsh-local-rightbar-old-width',stableWidth+'px');
    rootStyle.setProperty('--dsh-local-rightbar-new-width',newWidth+'px');
    rootStyle.setProperty('--dsh-local-rightbar-height',rect.height+'px');
    rootStyle.setProperty('--dsh-local-rightbar-left',rect.left+'px');
    rootStyle.setProperty('--dsh-local-rightbar-shift',shift+'px');
    rootStyle.setProperty('--dsh-local-rightbar-panel-shift',panelShift+'px');
    let background=getComputedStyle(centerEl).backgroundColor;
    if(background==='rgba(0, 0, 0, 0)'||background==='transparent')background='var(--dsw-alias-bg-base, Canvas)';
    rootStyle.setProperty('--dsh-local-rightbar-bg',background);
    if(opening)document.documentElement.setAttribute('data-dsh-local-rightbar-snap','pre');
    document.documentElement.setAttribute('data-dsh-local-rightbar-direction',direction);
    activeDirection=direction;
    active=true;
    let current: ViewTransition | null = null;
    try{
      current=document.startViewTransition(()=>{
        if(vt!==current||!active)return;
        document.documentElement.setAttribute('data-dsh-local-rightbar-snap','');
        frameEl.style.setProperty('transition','none','important');
        centerEl.removeAttribute('data-dsh-local-rightbar-freeze');
        centerEl.style.removeProperty('--dsh-local-rightbar-freeze-width');
        for(let pass=0;pass<2;pass++){
          ui.viewTabs?.measure?.();ui.headerBand?.measure?.();ui.headerVisibility?.measure?.();
          ui.viewTabs?.sync?.();ui.headerBand?.sync?.();ui.headerVisibility?.sync?.();
        }
        for(const toolbar of hiddenToolbars.all()){
          if(toolbar.getClientRects().length>0)toolbar.setAttribute('data-dsh-header-visibility','shown');
        }
        if(opening){rightbarEl.style.viewTransitionName=PANEL;}
        else releaseRestoredPanels();
      });
    }catch(_){
      active=false;
      activeDirection='';
      vt=null;
      return abort();
    }
    vt=current;
    current.finished.then(()=>{if(vt===current)finish();},()=>{if(vt===current)finish();});
    return true;
  }

  function onFrameMutation(){
    if(stopped||frame===null)return;
    const collapsed=frame.hasAttribute('data-rightbar-collapsed');
    const animating=frame.hasAttribute('data-animating');
    if(active){
      const reversed=activeDirection==='open'?collapsed:!collapsed;
      if(!animating||reversed||frame.hasAttribute('data-rightbar-fullscreen'))finish();
      previousCollapsed=collapsed;
      previousAnimating=animating;
      return;
    }
    if(!animating&&center!==null){
      const width=center.getBoundingClientRect().width;
      if(width>0)stableWidth=width;
    }
    if(center!==null&&rightbar!==null&&animating&&!previousAnimating){
      if(previousCollapsed===true&&!collapsed)arm('open');
      else if(previousCollapsed===false&&collapsed)arm('close');
    }
    previousCollapsed=collapsed;
    previousAnimating=animating;
  }

  function blockTransitionInput(e: Event) {
    if(!active)return;
    if(e.type==='pointermove'||e.type==='pointerover'||e.type==='pointerout'){
      e.stopImmediatePropagation();
      return;
    }
    const target=e.target;
    if(target instanceof Node&&((center!==null&&center.contains(target))||(rightbar!==null&&rightbar.contains(target)))){
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }

  function connect(){
    if(stopped)return;
    const nextRightbar=columns.all()[0]??null;
    const nextFrame=nextRightbar===null?null:nextRightbar.parentElement;
    if(nextFrame===null||nextRightbar===null){
      retryTimer=window.setTimeout(connect,300);
      return;
    }
    frame=nextFrame;
    rightbar=nextRightbar;
    center=rightbar.previousElementSibling instanceof HTMLElement?rightbar.previousElementSibling:null;
    side=center instanceof HTMLElement&&center.previousElementSibling instanceof HTMLElement?center.previousElementSibling:null;
    if(!(center instanceof HTMLElement)){
      stopFrameObserver=subscribeMutations(frame,{childList:true},connect);
      return;
    }
    const centerBox=center;
    const rect=centerBox.getBoundingClientRect();
    if(rect.width>0)stableWidth=rect.width;
    previousCollapsed=frame.hasAttribute('data-rightbar-collapsed');
    previousAnimating=frame.hasAttribute('data-animating');
    stopFrameObserver=subscribeMutations(frame,{attributes:true,attributeFilter:['data-animating','data-rightbar-collapsed']},onFrameMutation);
    stopWidthObserver=observeSize(centerBox,()=>{
      if(active||frame===null||frame.hasAttribute('data-animating')||centerBox.isConnected===false)return;
      const width=centerBox.getBoundingClientRect().width;
      if(width>0)stableWidth=width;
    });
    for(const type of ['pointermove','pointerover','pointerout','pointerdown','pointerup','mousedown','mouseup','click','dblclick','contextmenu','touchstart','touchend'])window.addEventListener(type,blockTransitionInput,true);
  }

  connect();
  return()=>{
    stopped=true;
    columns.release();
    hiddenToolbars.release();
    if(retryTimer!==0)window.clearTimeout(retryTimer);
    if(stopFrameObserver!==null)stopFrameObserver();
    if(stopWidthObserver!==null)stopWidthObserver();
    for(const type of ['pointermove','pointerover','pointerout','pointerdown','pointerup','mousedown','mouseup','click','dblclick','contextmenu','touchstart','touchend'])window.removeEventListener(type,blockTransitionInput,true);
    if(active)finish();
    if(style!==null){style.remove();style=null;}
    frame=null;center=null;rightbar=null;side=null;
  };
}