import {world2D} from "./engine/scene.js"
import {board,directions} from "./board.js"
const $=selector=>document.querySelector(selector)
const canvas=$('canvas'),ctx=canvas.getContext('2d')
const info=$('[role=status]'), sound=$('#audio')
const xy=i=>[(i%8)*100+50,Math.floor(i/8)*100+50]
function box(x,y,w,h,r,color){
 ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()
}
function poly(points,color){
 ctx.beginPath()
 for(const [x,y] of points)ctx.lineTo(x,y)
 ctx.closePath();ctx.fillStyle=color;ctx.fill()
}
function crystal(cell,lit){
 const [x,y]=xy(cell)
 ctx.save();ctx.translate(x,y)
 const colors=lit?['#caffef','#58e2be','#1bac9c','#087e88']:['#fff1bf','#ffce64','#fb9335','#ce592d']
 ctx.shadowColor=colors[2];ctx.shadowBlur=18
 poly([[0,-37],[29,-10],[22,19],[0,35],[-22,19],[-29,-10]],colors[2])
 ctx.shadowBlur=0
 poly([[0,-37],[29,-10],[0,-4],[-29,-10]],colors[1])
 poly([[0,-37],[0,-4],[-29,-10]],colors[0])
 poly([[0,-4],[29,-10],[22,19],[0,35]],colors[3])
 poly([[-29,-10],[0,-4],[0,35]],colors[1])
 ctx.restore()
}
function player(cell){
 const [x,y]=xy(cell)
 box(x-30,y-22,60,57,21,'#7263a1')
 box(x-30,y-30,60,57,21,'#d6caff')
 box(x-21,y-17,42,31,13,'#282746')
 for(const offset of [-10,6])box(x+offset,y-8,5,12,2,'#a6fff3')
 box(x-9,y-35,18,8,4,'#fff5cd')
}
function draw(level,state){
 ctx.fillStyle='#101925';ctx.fillRect(0,0,800,600)
 for(let cell=0;cell<48;cell++){
 const [x,y]=xy(cell),wall=level.walls.has(cell)
 box(x-47,y-47,94,94,14,wall?'#263853':'#192534')
 box(x-47,y-47,94,wall?80:89,14,wall?'#506786':'#222f40')
 if(wall){
 box(x-42,y-42,84,70,11,'#3d526f')
 for(let i=-1;i<=1;i++)box(x+i*15-3,y-18,6,20,3,'#2b3c54')
 }else box(x-3,y-5,6,6,3,'#334559')
 }
 for(const cell of level.goals){
 const [x,y]=xy(cell)
 ctx.save();ctx.strokeStyle='#63e7cd';ctx.lineWidth=4;ctx.shadowBlur=12;ctx.shadowColor=ctx.strokeStyle
 ctx.beginPath();ctx.arc(x,y,37,0,Math.PI*2);ctx.stroke()
 ctx.restore()
 }
 state.stones.forEach(i=>crystal(i,level.goals.includes(i)))
 player(state.player)
}
let audio
function tone(frequency){
 if(!audio||sound.getAttribute('aria-pressed')!=='true')return
 const osc=audio.createOscillator(),gain=audio.createGain()
 osc.frequency.value=frequency
 gain.gain.setValueAtTime(.07,audio.currentTime)
 gain.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.2)
 osc.connect(gain).connect(audio.destination)
 osc.start();osc.stop(audio.currentTime+.21)
}
sound.onclick=async()=>{
 try{
 audio??=new AudioContext()
 await audio.resume()
 const on=sound.getAttribute('aria-pressed')!=='true'
 sound.setAttribute('aria-pressed',String(on))
 sound.textContent=on?'Sound on':'Sound off'
 tone(520)
 }catch{sound.disabled=true;sound.textContent='Silent'}
}
async function start(){
 const [game,data]=await Promise.all(['game.json','scene.json'].map(async file=>(await fetch(file,{credentials:'omit',redirect:'error'})).json()))
 const level=board(world2D(data))
 document.title=$('h1').textContent=game.name
 const history=[level.initial]
 function render(){
 const state=history.at(-1),won=level.won(state)
 canvas.dataset.state=won?'won':'playing'
 info.textContent=won?'All crystals aligned. Puzzle solved!':'Push the crystals onto the rings. Use arrows or swipe.'
 $('output').textContent=String(history.length-1).padStart(2,'0')
 $('#undo').disabled=history.length===1
 draw(level,state)
 }
 function move(dir){
 const state=history.at(-1)
 if(level.won(state))return
 const next=level.move(state,dir)
 if(state===next)return
 history.push(next)
 tone(level.won(next)?880:next.stones!==state.stones?440:220)
 render()
 }
 $('#undo').onclick=()=>{if(history.length>1)history.pop();render()}
 $('#reset').onclick=()=>{history.length=1;render()}
 for(const button of document.querySelectorAll('[data-move]'))button.onclick=()=>move(button.dataset.move)
 canvas.onkeydown=e=>{
 if(e.altKey||e.ctrlKey||e.metaKey)return
 const dir=e.key.slice(5)
 if(e.key.startsWith('Arrow')&&Object.hasOwn(directions,dir)){e.preventDefault();move(dir)}
 }
 let start
 canvas.onpointerdown=e=>{if(e.isPrimary){canvas.focus();canvas.setPointerCapture(e.pointerId);start=[e.clientX,e.clientY]}}
 canvas.onpointerup=e=>{
 if(!start||!e.isPrimary)return
 const dx=e.clientX-start[0],dy=e.clientY-start[1]
 start=null
 if(Math.max(Math.abs(dx),Math.abs(dy))>10)move(Math.abs(dx)>Math.abs(dy)?dx>0?'Right':'Left':dy>0?'Down':'Up')
 }
 canvas.onpointercancel=()=>start=null
 render()
 canvas.focus({preventScroll:true})
}
start().catch(()=>{info.textContent='Board unavailable. Check scene.json using the validate command.'})
