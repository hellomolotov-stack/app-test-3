// Animated satin ribbon. Coordinates are local to the 358 × 148 banner. Time is in ms.
const clamp = x => Math.min(1,Math.max(0,x))
const smooth = x => x*x*(3-2*x)
const ramp = (t,a,b) => smooth(clamp((t-a)/(b-a)))
const bump = (t,a,b,c) => ramp(t,a,b)*(1-ramp(t,b,c))
const mix = (a,b,v) => a+(b-a)*v
// Hermite interpolation keeps the tips moving through the key poses.
function sample(keys,time) {
  const i = keys.findIndex(k => k[0]>=time)
  if (i<=0) return keys[i<0 ? keys.length-1 : 0].slice(1)
  const a=keys[i-1], b=keys[i], p=keys[i-2]||a, n=keys[i+1]||b
  const dt=b[0]-a[0], v=(time-a[0])/dt, s=smooth(v)
  return a.slice(1).map((x,j) => {
    const k=j+1
    const m0=(b[k]-p[k])*dt/(b[0]-p[0])
    const m1=(n[k]-a[k])*dt/(n[0]-a[0])
    return mix(x,b[k],s)+v*(1-v)*((1-v)*m0-v*m1)
  })
}
// The two selvedges of each tail. Each row describes the outer edge,
// fishtail cut, then the returning edge, relative to its own fold.
const left = [
  [0,     6,6, 36,4,62,-31,69,-76, 54,-62, 44,-78,45,-49,27,-23,-12,0],
  [85,    6,6, 34,2,56,-28,65,-72, 50,-58, 40,-74,41,-44,24,-21,-12,0],
  [220,   7,8, 49,3,71,-22,100,-54, 80,-50, 77,-70,59,-37,27,-30,-12,-4],
  [355,   0,10, 46,34,94,-4,133,-8, 113,-22, 127,-38,80,-39,54,6,1,-14],
  [470,  -8,9, 23,45,91,-1,120,36, 117,16, 137,12,105,-32,55,9,8,-13],
  [565,  -18,7, 18,56,71,3,109,58, 110,28, 131,31,109,-20,45,10,20,-14],
  [660,  -23,-3, -3,66,64,20,91,91, 98,68, 119,74,113,6,55,26,24,-19],
  [756,  -24,-13, -16,52,40,79,15,145, 40,126, 54,148,83,89,21,48,25,-17],
  [867,  -24,-10, -18,52,-18,98,-20,146, 4,126, 25,148,39,73,18,35,24,-20]
]
const right = [
  [0,    -4,0, 13,1,22,15,24,41, 35,32, 46,37,39,16,26,2,5,-7],
  [90,   -4,0, 13,1,23,15,26,39, 36,29, 48,34,38,13,25,1,5,-7],
  [215,  -5,0, 22,6,32,29,42,47, 49,32, 65,37,52,12,24,-1,5,-9],
  [340,  -6,5, 44,0,42,54,86,43, 72,30, 88,18,54,27,56,-13,3,-12],
  [455,  -4,12, 51,29,63,-26,103,-16, 90,-35, 106,-48,54,-61,38,4,2,-15],
  [560,  -21,7, 11,41,64,-4,114,21, 100,-1, 120,-16,69,-40,37,5,20,-16],
  [652,  -25,-5, -9,62,63,22,81,89, 91,66, 112,69,101,-1,43,33,23,-23],
  [742,  -25,-12, -19,59,29,78,9,135, 34,116, 51,137,78,62,15,33,25,-17],
  [835,  -25,-12, -10,65,-46,103,-31,147, -12,125, 12,145,4,85,32,26,25,-17]
]

const ns='http://www.w3.org/2000/svg'
const set=(node,props) => {
  for (const [attr,value] of Object.entries(props)) node.setAttribute(attr,value)
  return node
}
function add(parent,tag,props={}) {
  const child = set(parent.ownerDocument.createElementNS(ns,tag),props)
  parent.append(child)
  return child
}
const position=(el,transform) => el.setAttribute('transform',transform)
const opacity=(el,o) => el.setAttribute('opacity',clamp(o).toFixed(3))
const pair=(a,i) => a[i].toFixed(2)+' '+a[i+1].toFixed(2)
const pos=(x,y) => 'translate('+x+' '+y+')'
export function createBowMotion(button) {
  const svg=button.querySelector('svg.ny-sky')
  const tie=svg.querySelector('.ny-tie')
  const original=svg.querySelector('#foil-knot')
  const dims=svg.querySelector('#foil-knotLoop')
  if (!tie || !original || !dims) return null
  const defs=add(svg,'defs')
  const scene=add(svg,'g',{visibility:'hidden',transform:'translate(274 73) rotate(-4) scale(.74)'})
  // These layers all use the design's actual satin, weave and loop paths.
  const bands=add(defs,'g',{id:'ny-fold-bands'})
  const ends=add(defs,'g',{id:'ny-fold-ends'})
  const loops=add(defs,'g',{id:'ny-fold-loops'})
  const center=add(loops,'g')
  for (const path of [...original.children].slice(-2)) center.append(path.cloneNode(true))
  const glints=[...svg.querySelectorAll('.ny-glint')].map(el=>el.parentNode)
  const lighting=add(defs,'linearGradient',{id:'ny-sheen',gradientUnits:'userSpaceOnUse',x1:'-20',x2:'20',y1:'-10',y2:'10'})
  for (const [offset,alpha] of [[0,0],[.36,.28],[.49,.78],[.64,.22],[1,0]]) add(lighting,'stop',{offset,'stop-color':'#fffedf','stop-opacity':alpha})
  const cast=(name,blur,alpha) => {
    const shadow=add(scene,'use',{href:'#ny-fold-'+name,style:'filter:brightness(.12) blur('+blur+'px)',opacity:alpha})
    add(scene,'use',{href:'#ny-fold-'+name})
    return shadow
  }
  const bandShade=cast('bands',3,.28)
  const endShade=cast('ends',3.6,.38)
  const loopShade=cast('loops',4,.46)
  const light=add(scene,'use',{href:'#ny-twinkle'})
  const lens=add(scene,'use',{href:'#ny-twinkle'})
  const sides=[left,right].map((keys,i)=>{
    const angle=i?0:180
    const band=add(bands,'g',{transform:'rotate('+(angle+18)+')'})
    const id='ny-fabric-'+i
    const grad=add(defs,'linearGradient',{id,href:'#foil-satin',gradientUnits:'userSpaceOnUse',x1:i?-27:27,x2:i?27:-27,y1:0,y2:i?-3:3})
    const strap=add(band,'path',{fill:'url(#'+id+')'})
    const threads=add(band,'path',{fill:'url(#foil-weave)',opacity:'.54'})
    const seams=add(band,'path',{stroke:'#fbff9d','stroke-width':'.96',fill:'none'})
    const local=add(ends,'g',{transform:'rotate('+angle+')'})
    const fold=add(local,'g')
    const surface=add(fold,'path',{fill:'url(#foil-tail)',stroke:'#e6ff40','stroke-width':.75})
    const silk=add(fold,'path',{fill:'url(#foil-weave)',opacity:.25})
    const shine=add(fold,'path',{fill:'url(#ny-sheen)'})
    const edge=add(fold,'path',{fill:'none',stroke:'#ffffa9','stroke-width':1,opacity:'.83'})
    const ring=add(loops,'g')
    loops.insertBefore(ring,center)
    // Roll the return edge into the knot. Move the two faces of the loop
    // separately, so the opening pinches shut as its length is pulled out.
    const faces = [...dims.children].map(path=>{
      const part = path.cloneNode(true)
      ring.append(part)
      const values=path.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number)
      const commands=path.getAttribute('d').split(/-?\d+(?:\.\d+)?/g)
      return {part,values,commands}
    })
    return {i,keys,band,grad,strap,threads,seams,fold,surface,silk,shine,edge,ring,faces}
  })
  function pose(t) {
    const lift=bump(t,0,128,460)
    const squeeze=bump(t,0,70,168)
    const pop=bump(t,345,482,596)
    const loose=ramp(t,350,570)
    const flash=bump(t,392,483,600)
    const shift=3*lift-4*pop
    const dy=2*squeeze-3*lift-3*pop
    const knot=ramp(t,438,578)
    const hide=1-ramp(t,505,575)
    position(bandShade,pos(3,3+pop*4))
    position(endShade,pos(3,6+6*pop+lift*3))
    position(loopShade,pos(4,7+3*lift))
    position(center,pos(shift+9*knot,dy-4*knot)+' rotate('+(5*squeeze-12*lift+39*knot)+') scale('+((1-.10*squeeze+.15*pop)*(1-.38*knot))+' '+(1-.17*pop-.76*knot)+')')
    opacity(center,hide)
    position(light,pos(12+shift-23*loose,-14+dy+5*loose)+' scale('+(.58+.40*lift+flash*.74)+')')
    opacity(light,bump(t,28,255,585)*.94)
    position(lens,pos(-91+72*loose,4+8*pop)+' scale('+(pop*.63)+')')
    opacity(lens,pop)
    lighting.setAttribute('gradientTransform',pos(-30+160*ramp(t,150,540)-115*ramp(t,540,855),0))
    for (const s of sides) {
      const {i}=s
      const side=i?1:-1
      const time=t+(i?0:-25)*ramp(t,480,665)
      const pull=ramp(t,i?176:94,i?488:410)
      const twist=Math.sin(pull*Math.PI)
      const puff=1-.05*squeeze+.055*lift
      const length=(i?-1.03:.84)*(1-.982*pull)*puff
      const tilt=(i?23:14)+5*squeeze+7*lift-43*pull+9*twist
      const thick=(i?1.03:1)*(1-.81*pull)*puff
      position(s.ring,pos((i?0:-1)+shift,(i?1:-4)+dy)+' scale('+length+' '+thick+') rotate('+tilt+')')
      opacity(s.ring,1-ramp(pull,.897,.995))
      for (const {part,values,commands} of s.faces) {
        let d=commands[0]
        for (let k=0;k<values.length;k+=2) {
          const x=values[k], y=values[k+1], r=-x/92
          const roll=twist*(r*r*12-7*r+y*r*.37)
          const curve=x+twist*(.16*y+4*Math.sin(r*Math.PI))
          d+=curve.toFixed(2)+' '+(y+roll).toFixed(2)+commands[k+2]
        }
        part.setAttribute('d',d)
      }
      // Move the fold and the band as a continuous piece of cloth. At
      // release, tension accelerates each end back around its own edge.
      const slide=clamp((time-510)/330)
      const travel=slide*slide*(385-78*slide)
      const sway=bump(time,476,614,788)*(i?4:6)-bump(time,680,771,858)*18
      const fx=shift*side+sway+.309*travel
      const fy=dy*side-.951*travel
      const bx=fx*.951+fy*.309
      const by=-fx*.309+fy*.951
      const a=sample(s.keys,time)
      // The tips turn towards the viewer before they reach the lettering.
      const reach=Math.max(a[6]+a[7]*.07,a[10]+a[11]*.07)
      const lean=clamp((reach+fx+fy*.07-105)/Math.max(1,reach))*(1-ramp(time,694,744))
      for(let k=2;k<=14;k+=2) a[k]*=1-lean*ramp(a[k],20,64)
      // Both pieces have the same fold line in different local spaces.
      const crease=ramp(time,320,530)
      const u=27-9*bump(time,208,420,586)-3*lift
      const edge=(k,edgeX)=>[
        bx+mix(edgeX,a[k]*.951+a[k+1]*.309,crease),
        by+mix(.28,-a[k]*.309+a[k+1]*.951+.5,crease)
      ]
      const [x1,y1]=edge(0,-u), [x2,y2]=edge(16,u)
      const start=Math.min(-182,by-106)
      const bandLine=(x,ex,ey)=>'M'+x+' '+start+' C'+x+' '+(by-76)+' '+ex+' '+(ey-38)+' '+ex+' '+ey
      const d=bandLine(-27,x1,y1)+' L'+x2+' '+y2+' C'+x2+' '+(y2-38)+' 27 '+(by-76)+' 27 '+start+'Z'
      s.strap.setAttribute('d',d)
      s.threads.setAttribute('d',d)
      s.seams.setAttribute('d',bandLine(-24.4,x1+2,y1-1)+bandLine(24.4,x2-2,y2-1))
      s.grad.setAttribute('gradientTransform',pos(bx*.52,0))
      position(s.fold,pos(fx,fy))
      const front='M'+pair(a,0)+' C'+pair(a,2)+' '+pair(a,4)+' '+pair(a,6)
      const back='M'+pair(a,10)+' C'+pair(a,12)+' '+pair(a,14)+' '+pair(a,16)
      const tail=front+' L'+pair(a,8)+' L'+back.slice(1)+'Z'
      for(const p of [s.surface,s.silk,s.shine]) p.setAttribute('d',tail)
      s.edge.setAttribute('d',front+' '+back)
      opacity(s.shine, .7*bump(time,120,365,854))
    }
    const away=1-ramp(t,30,250)
    for(const g of glints) opacity(g,away)
    button.style.setProperty('--unwind',String(ramp(t,380,819)))
  }
  return {
    draw(t) {
      tie.style.visibility='hidden'
      scene.style.visibility='visible'
      pose(t)
    },
    reset() {
      scene.style.visibility='hidden'
      tie.style.visibility=''
      for(const g of glints) g.removeAttribute('opacity')
      button.style.removeProperty('--unwind')
    }
  }
}
