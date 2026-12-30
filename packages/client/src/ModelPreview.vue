<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue'
import {Box3,DirectionalLight,HemisphereLight,Mesh,PerspectiveCamera,Scene,Sphere,Texture,WebGLRenderer} from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'

const props=defineProps<{url:string}>()
const canvas=ref<HTMLCanvasElement>(),status=ref('正在加载模型…')
let disposed=false
let cleanup:()=>void
onBeforeUnmount(()=>{
 disposed=true
 cleanup?.()
})

onMounted(async()=>{
 try{
  const el=canvas.value!
  const renderer=new WebGLRenderer({canvas:el,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const camera=new PerspectiveCamera(40)
  const scene=new Scene()
  const controls=new OrbitControls(camera,el)
  const textures=new KTX2Loader().detectSupport(renderer)
  const render=()=>renderer.render(scene,camera)
  const resize=new ResizeObserver(()=>{
   camera.aspect=el.clientWidth/el.clientHeight
   camera.updateProjectionMatrix()
   renderer.setSize(el.clientWidth,el.clientHeight,false)
   render()
  })
  cleanup=()=>{
   resize.disconnect()
   controls.dispose()
   textures.dispose()
   renderer.dispose()
   renderer.forceContextLoss()
  }
  const {scene:model}=await new GLTFLoader().setKTX2Loader(textures).loadAsync(props.url)
  function release(){
   model.traverse(obj=>{
    if(!(obj instanceof Mesh))return
    obj.geometry.dispose()
    for(const material of [obj.material].flat()){
     for(const value of Object.values(material))if(value instanceof Texture)value.dispose()
     material.dispose()
    }
   })
  }
  if(disposed){release();return}
  const disposeRenderer=cleanup
  cleanup=()=>{release();disposeRenderer()}
  const light=new DirectionalLight(0xffffff,2.4)
  light.position.set(3,5,2)
  scene.add(model,new HemisphereLight(0xffffff,0xbac4de,2),light)
  const {center,radius}=new Box3().setFromObject(model).getBoundingSphere(new Sphere())
  const aspect=el.clientWidth/el.clientHeight
  const angle=Math.atan(Math.tan(Math.PI/9)*Math.min(1,aspect))
  const distance=radius*1.1/Math.sin(angle)
  camera.near=radius/1000
  camera.far=distance*100
  camera.position.set(1,0.8,1.5).setLength(distance).add(center)
  controls.target.copy(center)
  controls.update()
  controls.addEventListener('change',render)
  resize.observe(el)
  status.value=''
 }catch(e){
  if(!disposed){
   console.error(e)
   status.value='模型加载失败，请检查模型资源和 WebGL 支持'
  }
 }
})
</script>

<template>
 <div class="stage">
  <canvas ref="canvas"/>
  <span :class="{loading:status}">{{status||'拖动旋转 · 滚轮缩放 · 右键平移'}}</span>
 </div>
</template>

<style scoped>
.stage,canvas{display:block;width:100%;height:100%}
.stage{position:relative;background:var(--panel)}
span{position:absolute;bottom:14px;width:100%;text-align:center;color:var(--soft);pointer-events:none}
.loading{bottom:50%}
</style>
