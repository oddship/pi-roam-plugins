// SPDX-License-Identifier: MIT
export const samples = {
	Scene: [
		"3D",
		`Card("Wind tunnel · lift by station", [
  Scene([
    {shape:"grid", size:6, step:1},
    [2,4,7,6,3].map((v,i) => [
      {shape:"box", at:[i-2,v/6,0], size:[0.7,v/3,0.9], color:"chart2"},
      {shape:"point", at:[i-2,v/3+0.1,0], hint:"Station " + fmt(i+1) + ": " + fmt(v) + " N"},
      {shape:"label", at:[i-2,0,1], text:fmt(i+1)}
    ])
  ], camera:{yaw:0.38,pitch:0.35})
])`,
		`$rate = 1
orbit = t => [
 {shape:"sphere", at:[0,0,0], radius:0.58, color:"warn", glow:1},
 {shape:"sprite", at:[0,0,0], color:"warn", size:150},
 {shape:"path", points:range(0,65).map(i => [2*cos(i*PI/32),0,2*sin(i*PI/32)])},
 {shape:"sphere", at:[2*cos(t*$rate),0,2*sin(t*$rate)], radius:0.23, color:"chart1"},
 {shape:"label", at:[2*cos(t*$rate),0.45,2*sin(t*$rate)], text:"Probe"}
]
Scene(orbit)
Slider($rate,0,3,0.1,label:"Angular speed")`,
		`$gain = 0.6
ridge = (x,z) => $gain*cos(4*x)*sin(3*z)
Scene([{shape:"surface", f:ridge, detail:26, colors:["chart1","chart2","warn"]}, {shape:"axes", size:1.25}])
Slider($gain,0,1,0.05,label:"Amplitude")`,
		`Scene([{shape:"mesh", vertices:[[-1,0,-1],[1,0,-1],[0,0,1],[0,1.6,0]], faces:[[0,1,2],[0,1,3],[1,2,3],[2,0,3]], color:"chart3", glass:true}, {shape:"line", from:[-2,0.4,0], to:[2,0.4,0], width:3, color:"warn"}],spin:0.3)`,
		`Scene([-1,1].map(x => [
 {shape:"cylinder", radius:0.8, height:0.25, at:[x,0,0], color:"muted"},
 {shape:"sphere", radius:0.72, at:[x,0.86,0], metal:(x+1)/2, color:"chart4"},
 {shape:"label", at:[x,1.9,0], text:x < 0 ? "Matte" : "Metal"}
]),spin:0.18)`,
	],
	Shader: [
		"3D",
		`Shader(\`void mainImage(out vec4 col, in vec2 xy) {
  vec2 p = (xy - 0.5*iResolution.xy) / iResolution.y;
  float rings = 0.5 + 0.5*cos(42.0*length(p)*iCamera.z - 3.0*iTime + iCamera.x);
  col = vec4(0.12, rings*0.8, 0.9, rings);
}\`, orbit:true, blend:"alpha")`,
		`$speed = 1
$warm = false
Shader(\`void mainImage(out vec4 col, in vec2 xy) {
  vec2 p = xy/iResolution.xy;
  float w = sin(p.x*14.0+iTime*speed)+cos(p.y*11.0-iTime*speed);
  vec3 rgb = mix(vec3(0.1,0.6,0.95),vec3(1.0,0.5,0.1),warm);
  col = vec4(rgb*(0.52+0.24*w),1.0);
}\`,inputs:{speed:$speed,warm:$warm},bloom:0.5)
Slider($speed,0,4,0.1,label:"Speed")
Toggle($warm,"Warm palette")`,
		`Shader(\`void mainImage(out vec4 col, in vec2 xy) {
 col = texture(iChannel0,xy/iResolution.xy);
}\`,buffers:[\`void mainImage(out vec4 col, in vec2 xy) {
 vec2 uv = xy/iResolution.xy;
 vec2 path = 0.5 + 0.36*sin(iTime*vec2(1.4,2.3));
 vec2 tip = mix(path,iMouse.xy/iResolution.xy,step(0.01,iMouse.z));
 float ink = exp(-500.0*dot(uv-tip,uv-tip));
 vec3 old = texture(iChannel0,uv).rgb;
 col = vec4(0.91*old+ink*vec3(0.4,0.9,0.6),1.0);
}\`],blend:"light")`,
	],
} as const;
