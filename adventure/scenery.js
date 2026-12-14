import * as T from "./three.module.min.js";

// Opaque, stationary scenery under fixed lighting. Preserve depth so actors
// and translucent sprites can still pass behind the cached geometry.
export function scenery(renderer, scene, roots) {
  const target = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  });
  const material = new T.ShaderMaterial({
    uniforms: {
      image: { value: target.texture },
      depthMap: { value: target.depthTexture },
    },
    depthFunc: T.AlwaysDepth,
    vertexShader: "void main(){ gl_Position = vec4(position.xy,0.,1.); }",
    fragmentShader: `
      uniform sampler2D image;
      uniform sampler2D depthMap;
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        gl_FragDepth = texelFetch(depthMap, p, 0).r;
        gl_FragColor = texelFetch(image, p, 0);
        #include <colorspace_fragment>
      }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const background = new T.Scene();
  background.add(quad);
  const view = new T.Matrix4(),
    projection = new T.Matrix4();
  let ready = false,
    refreshed = false;
  function invalidate() {
    ready = false;
  }
  function render(camera) {
    refreshed = false;
    const { width, height } = renderer.domElement;
    camera.updateMatrixWorld();
    if (
      !ready ||
      width !== target.width ||
      height !== target.height ||
      !view.equals(camera.matrixWorld) ||
      !projection.equals(camera.projectionMatrix)
    ) {
      target.setSize(width, height);
      const hidden = scene.children.filter(
        (o) => o.visible && !o.isLight && !roots.includes(o),
      );
      try {
        for (const o of hidden) o.visible = false;
        renderer.setRenderTarget(target);
        const gl = renderer.getContext();
        if (
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          return false;
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(null);
        for (const o of hidden) o.visible = true;
      }
      view.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      ready = true;
      refreshed = true;
    }
    renderer.render(background, camera);
    try {
      renderer.autoClear = false;
      for (const o of roots) o.visible = false;
      renderer.render(scene, camera);
    } finally {
      for (const o of roots) o.visible = true;
      renderer.autoClear = true;
    }
    return true;
  }
  return {
    invalidate,
    render,
    get refreshed() {
      return refreshed;
    },
    dispose() {
      target.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
