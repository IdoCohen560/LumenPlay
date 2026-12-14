// Inputs are data. Only internal node indices and validated numeric literals enter GLSL.
export function compile(doc, particles) {
  const { nodes, output, burst } = doc;
  const byId = new Map(nodes.map((n, i) => [n.id, i]));
  if (byId.size !== nodes.length) throw Error("DUPLICATE_NODE");
  if (
    !Array.isArray(burst.radius) ||
    !Array.isArray(burst.opacity) ||
    typeof burst.color !== "string"
  )
    throw Error("burst");
  particles(burst, 640, 640, "low");
  const lines = [],
    active = new Set(),
    done = new Set();
  function visit(id) {
    if (!byId.has(id)) throw Error("MISSING_INPUT " + id);
    const i = byId.get(id),
      name = "n" + i;
    if (active.has(id)) throw Error("CYCLE " + id);
    if (done.has(id)) return name;
    active.add(id);
    const { op, inputs, color, weight } = nodes[i];
    if (inputs.length !== { color: 0, mix: 2, rim: 1 }[op])
      throw Error("INPUT_COUNT " + id);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1)
      throw Error("WEIGHT " + id);
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error("COLOR " + id);
    const [a, b] = inputs.map(visit);
    const rgb =
      "vec3(" +
      color
        .slice(1)
        .match(/../g)
        .map((s) => (parseInt(s, 16) / 255).toFixed(6))
        .join(",") +
      ")";
    const t = weight.toFixed(6);
    const expr =
      op === "color"
        ? rgb
        : op === "mix"
          ? "mix(" + a + "," + b + "," + t + ")"
          : "mix(" + a + "," + rgb + ",edge*" + t + ")";
    lines.push("vec3 " + name + " = " + expr + ";");
    active.delete(id);
    done.add(id);
    return name;
  }
  const last = visit(output);
  if (done.size !== nodes.length)
    throw Error("UNUSED_NODE " + nodes.find((n) => !done.has(n.id)).id);
  return {
    order: [...done],
    burst,
    variant: {
      vertex: `#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2);
 gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`,
      fragment: `#version 300 es
precision highp float;
out vec4 result;
void main(){
 vec2 p=(gl_FragCoord.xy-320.0)/176.0;
 float r=length(p);
 vec3 bg=vec3(0.035,0.052,0.108)+vec3(0.07,0.11,0.18)*exp(-r*r);
 if(r>1.0){result=vec4(bg,1.0);return;}
 vec3 normal=vec3(p,sqrt(max(0.0,1.0-r*r)));
 float edge=pow(1.0-normal.z,1.6);
 ${lines.join("\n ")}
 vec3 l=normalize(vec3(-0.6,0.7,0.6));
 float diffuse=0.26+0.74*max(dot(normal,l),0.0);
 float spec=pow(max(dot(normal,normalize(l+vec3(0,0,1))),0.0),32.0);
 result=vec4(${last}*(diffuse+edge)+spec*0.56,1.0);
}`,
    },
  };
}
