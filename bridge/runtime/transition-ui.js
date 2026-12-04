import {evaluateTransitionEase} from './shot-transition.js?v=2aa198ddf78b';

const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
const clamp=value=>Math.max(0,Math.min(1,Number(value)||0));

export function createTransitionUI({onSeek,onPlay,onReplay,onConfigure,onPair,onSettings}={}) {
  let state=null,dragging=null,disposed=false;
  const points=()=>['x1','y1','x2','y2'].map(key=>clamp($('transition-'+key).value));
  function configureBezier(){const bezier=points();$('transition-ease').value='cubic-bezier';onConfigure({ease:'cubic-bezier',bezier});}
  function drawCurve(){
    const config={ease:state?.ease||'cubic-bezier',bezier:state?.bezier||[.4,0,.2,1]};
    const coords=Array.from({length:81},(_,i)=>{const x=i/80,y=evaluateTransitionEase(x,config);return [20+220*x,118-110*y];});
    $('transition-curve-path').setAttribute('d','M'+coords.map(p=>p.map(n=>n.toFixed(3)).join(',')).join('L'));
    const [x1,y1,x2,y2]=config.bezier;
    $('transition-handle-line-1').setAttribute('x2',String(20+220*x1));$('transition-handle-line-1').setAttribute('y2',String(118-110*y1));
    $('transition-handle-line-2').setAttribute('x2',String(20+220*x2));$('transition-handle-line-2').setAttribute('y2',String(118-110*y2));
    for(const [id,x,y] of [['1',x1,y1],['2',x2,y2]]){const circle=$('transition-handle-'+id);circle.setAttribute('cx',String(20+220*x));circle.setAttribute('cy',String(118-110*y));circle.style.opacity=config.ease==='cubic-bezier'?'1':'.35';}
    const p=state?.progress||0,eased=evaluateTransitionEase(p,config);$('transition-curve-dot').setAttribute('cx',String(20+220*p));$('transition-curve-dot').setAttribute('cy',String(118-110*eased));
  }
  function update(next){
    if(disposed)return;state=next;
    const hasPair=!!next?.hasPair;
    $('shot-transition-controls').hidden=!next?.available;
    $('shot-transition-play').disabled=!hasPair;$('shot-transition-replay').disabled=!hasPair;$('shot-transition-progress').disabled=!hasPair;
    $('shot-transition-play').textContent=next?.playing?'Ⅱ':'▶';$('shot-transition-play').setAttribute('aria-label',next?.playing?'暂停分镜过渡':'播放分镜过渡');$('shot-transition-play').setAttribute('aria-pressed',String(!!next?.playing));
    $('shot-transition-label').textContent=hasPair?`${next.fromLabel||'当前画面'} → ${next.toLabel||'目标分镜'}`:'选择两个分镜，预览连续过渡';
    if(document.activeElement!==$('shot-transition-progress'))$('shot-transition-progress').value=String(next?.progress||0);
    $('shot-transition-percent').textContent=((next?.progress||0)*100).toFixed(1)+'%';
    if(document.activeElement!==$('shot-transition-duration'))$('shot-transition-duration').value=String(next?.duration||1.6);
    if(document.activeElement!==$('transition-ease'))$('transition-ease').value=next?.ease||'cubic-bezier';
    const bezier=next?.bezier||[.4,0,.2,1];['x1','y1','x2','y2'].forEach((key,i)=>{if(document.activeElement!==$('transition-'+key))$('transition-'+key).value=String(Number(bezier[i].toFixed(3)));});
    drawCurve();
  }
  function setChoices(entries){
    for(const id of ['transition-from','transition-to']){
      const input=$(id),saved=input.value;input.replaceChildren();
      if(id==='transition-from')input.add(new Option('当前画面',''));
      for(const entry of entries)input.add(new Option(entry.label,entry.id));
      if([...input.options].some(option=>option.value===saved))input.value=saved;
      else if(id==='transition-to'&&entries[2])input.value=entries[2].id;
    }
  }
  function setPair(fromId,toId){
    const from=$('transition-from'),to=$('transition-to');from.value=[...from.options].some(o=>o.value===fromId)?fromId:'';
    if([...to.options].some(o=>o.value===toId))to.value=toId;
  }
  $('shot-transition-play').addEventListener('click',()=>onPlay());$('shot-transition-replay').addEventListener('click',()=>onReplay());
  $('shot-transition-progress').addEventListener('input',()=>onSeek(Number($('shot-transition-progress').value)));
  $('shot-transition-duration').addEventListener('change',()=>{const value=Number($('shot-transition-duration').value);onConfigure({duration:Math.max(.2,Math.min(10,Number.isFinite(value)&&value>0?value:1.6))});});
  $('transition-ease').addEventListener('change',()=>onConfigure({ease:$('transition-ease').value}));
  for(const key of ['x1','y1','x2','y2'])$('transition-'+key).addEventListener('input',configureBezier);
  $('transition-pair-play').addEventListener('click',()=>onPair({fromId:$('transition-from').value,toId:$('transition-to').value}));
  $('shot-transition-settings').addEventListener('click',()=>{onSettings?.();const details=$('transition-curve-editor');details.open=!details.open;if(details.open)details.scrollIntoView({block:'nearest',behavior:'instant'});});
  const svg=$('transition-curve-svg');
  for(const id of ['1','2'])$('transition-handle-'+id).addEventListener('pointerdown',event=>{dragging=id;event.currentTarget.setPointerCapture(event.pointerId);event.preventDefault();});
  svg.addEventListener('pointermove',event=>{
    if(!dragging)return;const rect=svg.getBoundingClientRect(),x=clamp(((event.clientX-rect.left)/rect.width*260-20)/220),y=clamp((118-(event.clientY-rect.top)/rect.height*138)/110);
    $('transition-x'+dragging).value=String(x);$('transition-y'+dragging).value=String(y);configureBezier();
  });
  const endDrag=()=>{dragging=null;};svg.addEventListener('pointerup',endDrag);svg.addEventListener('pointercancel',endDrag);svg.addEventListener('lostpointercapture',endDrag);
  return {update,setChoices,setPair,dispose(){disposed=true;dragging=null;}};
}
