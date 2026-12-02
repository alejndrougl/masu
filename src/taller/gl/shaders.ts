// Shaders del Taller. Toda la pintura vive en texturas de media precisión (RGBA16F):
//   PAINT  rgb = color lineal del pigmento en la superficie, a = cuánto pigmento hay (0 = papel limpio)
//   SURF   r = grosor (impasto), g = humedad de la pintura, b = rapidez de secado, a = aceite (brillo)
//   WATER  r = agua sobre el papel, g = humedad del papel
//   WPIG   rgb = K/S por canal del pigmento suspendido en el agua, a = masa de pigmento
//   PAPER  r = relieve del papel, g = absorción, b = huecos donde granula el pigmento
// La mezcla es Kubelka-Munk espectral (38 bandas) con los espectros base de Spectral.js.
import { SPECTRAL_DATA } from './spectral';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const KM = `
${SPECTRAL_DATA}
float lumY(vec3 l) { return max(dot(l, vec3(0.21263901, 0.71516868, 0.07219232)), 1e-4); }
// Pesos de los 7 espectros base (blanco, cian, magenta, amarillo, rojo, verde, azul) para un color lineal.
void spWeights(vec3 l, out float w[7]) {
  l = clamp(l, 0.0, 1.0);
  float wh = min(l.r, min(l.g, l.b));
  vec3 d = l - wh;
  w[0] = wh;
  w[1] = min(d.g, d.b);
  w[2] = min(d.r, d.b);
  w[3] = min(d.r, d.g);
  w[4] = max(0.0, min(d.r - d.b, d.r - d.g));
  w[5] = max(0.0, min(d.g - d.b, d.g - d.r));
  w[6] = max(0.0, min(d.b - d.g, d.b - d.r));
}
float spAt(float w[7], int i) {
  return clamp(w[0] * SP_W[i] + w[1] * SP_C[i] + w[2] * SP_M[i] + w[3] * SP_Y[i] + w[4] * SP_R[i] + w[5] * SP_G[i] + w[6] * SP_B[i], 1e-4, 1.0);
}
float KSf(float R) { return (1.0 - R) * (1.0 - R) / (2.0 * R); }
float KMf(float ks) { return 1.0 + ks - sqrt(ks * ks + 2.0 * ks); }
// Mezcla dos pinturas como pigmento: azul + amarillo da verde, no gris.
vec3 kmMix(vec3 a, float wa, vec3 b, float wb) {
  if (wb <= 1e-5) return a;
  if (wa <= 1e-5) return b;
  float ca = wa * wa * lumY(a);
  float cb = wb * wb * lumY(b);
  float t = ca + cb;
  ca /= t; cb /= t;
  float A[7]; float B[7];
  spWeights(a, A); spWeights(b, B);
  vec3 xyz = vec3(0.0);
  for (int i = 0; i < 38; i++) {
    float ks = ca * KSf(spAt(A, i)) + cb * KSf(spAt(B, i));
    float R = KMf(ks);
    xyz += vec3(CMF_X[i], CMF_Y[i], CMF_Z[i]) * R;
  }
  return clamp(XYZ_RGB * xyz, 0.0, 1.0);
}
// K/S por canal: barato, para el pigmento que viaja en el agua (se promedia linealmente).
vec3 toKS3(vec3 l) { vec3 R = clamp(l, 0.02, 0.995); return (1.0 - R) * (1.0 - R) / (2.0 * R); }
vec3 fromKS3(vec3 ks) { return 1.0 + ks - sqrt(ks * ks + 2.0 * ks); }
`;

const NOISE = `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/** Cuadro que cubre la región de trabajo; vPos son píxeles del lienzo. */
export const QUAD_VS = `${HEAD}
uniform vec4 uRect; // x, y, w, h en píxeles del lienzo
uniform vec2 uSize;
out vec2 vPos;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vPos = uRect.xy + c * uRect.zw;
  gl_Position = vec4(vPos / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Cuadro de pantalla completa del destino (para el pincel y la presentación). */
export const FULL_VS = `${HEAD}
out vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = c;
  gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0);
}`;

const DAB_COMMON = `
uniform vec2 uCenter;      // centro de la pincelada, píxeles del lienzo
uniform float uRadius;     // radio a lo ancho
uniform float uAspect;     // largo/ancho de la huella (inclinación del lápiz, espátula)
uniform vec2 uAxis;        // dirección de la huella (coseno, seno)
uniform float uPress;      // presión 0..1 ya con su curva
uniform float uHard;       // dureza del borde
uniform float uBristles;   // cuántas cerdas a lo ancho
uniform float uBristleAmt; // 0 = huella lisa, 1 = surcos marcados
uniform float uSeed;       // semilla del trazo: las cerdas no cambian dentro de un trazo
uniform float uSquare;     // 0 = redonda, 1 = rectangular (espátula, plano)

// Coordenadas locales de la huella: x a lo largo, y a lo ancho, en -1..1.
vec2 dabLocal(vec2 p) {
  vec2 d = p - uCenter;
  vec2 l = vec2(dot(d, uAxis), dot(d, vec2(-uAxis.y, uAxis.x))) / uRadius;
  l.x /= uAspect;
  return l;
}
float dabShape(vec2 l) {
  float r = mix(length(l), max(abs(l.x), abs(l.y)), uSquare);
  return 1.0 - smoothstep(uHard, 1.0, r);
}
float bristleAt(float across) {
  float u = (across * 0.5 + 0.5) * uBristles;
  float id = floor(u);
  float f = fract(u);
  float h = hash11(id * 7.13 + uSeed * 91.7);
  float h2 = hash11(id * 3.71 + uSeed * 17.3);
  // cada cerda tiene su ancho y su carga; algunas casi no tocan
  float w = 0.38 + 0.2 * h2;
  float s = smoothstep(0.5 - w, 0.5 - w * 0.2, f) * (1.0 - smoothstep(0.5 + w * 0.2, 0.5 + w, f));
  // la cerda vecina tapa parte del hueco: los surcos son suaves, no rayas de código de barras
  s = max(s, 0.55 * hash11(id * 1.37 + uSeed * 5.1));
  return mix(1.0, s * (0.6 + 0.4 * h), uBristleAmt);
}
`;

/** Deposita pintura del pincel en el lienzo (PAINT y SURF). */
export const DAB_FS = `${HEAD}${KM}${NOISE}${DAB_COMMON}
in vec2 vPos;
uniform sampler2D uPaint;
uniform sampler2D uSurf;
uniform sampler2D uBrush;
uniform sampler2D uPaper;
uniform vec2 uSize;
uniform float uPaperScale;
uniform float uFlow;     // cuánta pintura suelta el pincel
uniform float uCover;    // poder cubriente: 1 tapa, bajo = veladura
uniform float uImpasto;  // grosor que deja
uniform float uWet;      // humedad que deja
uniform float uDryRate;  // velocidad de secado de este medio
uniform float uOil;      // aceite (brillo)
uniform float uKnife;    // aplana lo que hay debajo
uniform float uDryBrush; // pincel seco: solo toca las crestas del papel
uniform float uErase;    // 1 = borrador
layout(location = 0) out vec4 oPaint;
layout(location = 1) out vec4 oSurf;
void main() {
  ivec2 ip = ivec2(vPos);
  vec4 P = texelFetch(uPaint, ip, 0);
  vec4 S = texelFetch(uSurf, ip, 0);
  vec2 l = dabLocal(vPos + 0.5);
  float shape = dabShape(l);
  if (shape <= 0.0) { oPaint = P; oSurf = S; return; }
  float bristle = bristleAt(l.y);
  float m = shape * bristle * uPress;
  if (uErase > 0.5) {
    float k = clamp(m * uFlow, 0.0, 1.0);
    oPaint = vec4(P.rgb, P.a * (1.0 - k));
    oSurf = vec4(S.r * (1.0 - k), S.g * (1.0 - k), S.b, S.a);
    return;
  }
  vec4 B = texture(uBrush, l * 0.5 + 0.5);
  float paperH = texture(uPaper, vPos / uPaperScale).r;
  // Con poca carga la pintura solo se queda en las crestas del papel o del lienzo.
  float tooth = smoothstep(0.15, 0.85, paperH + B.a * 0.9 - 0.25 - uDryBrush * 0.45);
  float dep = clamp(m * B.a * uFlow * mix(1.0, tooth, max(uDryBrush, 1.0 - B.a)), 0.0, 1.0);
  float cover = dep * uCover;
  vec3 col = P.a < 1e-3 ? B.rgb : kmMix(P.rgb, P.a * (1.0 - cover), B.rgb, cover + dep * 0.15);
  float amt = clamp(P.a + cover + dep * 0.08, 0.0, 1.0);
  float h = S.r;
  h = mix(h, h * 0.35, clamp(m * uKnife, 0.0, 1.0));
  h += dep * uImpasto * (0.55 + 0.45 * bristle);
  float wet = max(S.g, clamp(dep * 3.0, 0.0, 1.0) * uWet);
  float k = clamp(dep * 3.0, 0.0, 1.0);
  oPaint = vec4(col, amt);
  oSurf = vec4(min(h, 4.0), wet, mix(S.b, uDryRate, k), mix(S.a, uOil, k));
}`;

/** El pincel recoge pintura húmeda del lienzo: se ensucia y arrastra el color, como uno de verdad. */
export const PICKUP_FS = `${HEAD}${KM}${NOISE}${DAB_COMMON}
in vec2 vUv;
uniform sampler2D uPaint;
uniform sampler2D uSurf;
uniform sampler2D uBrush;
uniform vec2 uSize;
uniform float uPickup;   // cuánto color recoge de la pintura húmeda
uniform float uRewet;    // recoge también pintura seca (gouache)
uniform float uDeplete;  // cuánto se descarga en cada toque
out vec4 oBrush;
void main() {
  vec4 B = texture(uBrush, vUv);
  vec2 l = vUv * 2.0 - 1.0;
  float shape = dabShape(l);
  vec2 local = vec2(l.x * uAspect, l.y) * uRadius;
  vec2 world = uCenter + local.x * uAxis + local.y * vec2(-uAxis.y, uAxis.x);
  if (shape <= 0.0 || any(lessThan(world, vec2(0.0))) || any(greaterThanEqual(world, uSize))) { oBrush = B; return; }
  vec4 P = texture(uPaint, world / uSize);
  vec4 S = texture(uSurf, world / uSize);
  float m = shape * uPress;
  float wet = smoothstep(0.02, 0.4, S.g);
  float pick = clamp(m * P.a * (uPickup * wet + uRewet * (1.0 - wet)), 0.0, 1.0);
  vec3 c = B.a < 1e-3 ? P.rgb : kmMix(B.rgb, B.a, P.rgb, pick);
  float a = clamp(B.a * (1.0 - uDeplete * m) + pick * 0.7, 0.0, 1.0);
  oBrush = vec4(c, a);
}`;

/** Llena el pincel con un color (al empezar el trazo); si no se limpia, se mezcla con lo que traía. */
export const FILL_FS = `${HEAD}${KM}
in vec2 vUv;
uniform sampler2D uBrush;
uniform vec3 uColor;
uniform float uLoad;
uniform float uClean; // 1 = pincel limpio
uniform float uKeepDirt;
out vec4 oBrush;
void main() {
  vec4 B = texture(uBrush, vUv);
  if (uClean > 0.5 || B.a < 1e-3) { oBrush = vec4(uColor, uLoad); return; }
  vec3 c = kmMix(B.rgb, B.a * uKeepDirt, uColor, uLoad);
  oBrush = vec4(c, max(uLoad, B.a));
}`;

/** Pincel de acuarela o con mucha agua: deja agua y pigmento suspendido. */
export const WATER_DAB_FS = `${HEAD}${NOISE}${DAB_COMMON}
${KM}
in vec2 vPos;
uniform sampler2D uWater;
uniform sampler2D uWPig;
uniform sampler2D uBrush;
uniform float uWaterAmt;  // agua que suelta
uniform float uPigment;   // pigmento que lleva el agua
uniform float uLift;      // pincel limpio y húmedo: levanta pigmento
layout(location = 0) out vec4 oWater;
layout(location = 1) out vec4 oWPig;
void main() {
  ivec2 ip = ivec2(vPos);
  vec4 W = texelFetch(uWater, ip, 0);
  vec4 G = texelFetch(uWPig, ip, 0);
  vec2 l = dabLocal(vPos + 0.5);
  float shape = dabShape(l);
  if (shape <= 0.0) { oWater = W; oWPig = G; return; }
  float m = shape * mix(1.0, bristleAt(l.y), 0.35) * uPress;
  vec4 B = texture(uBrush, l * 0.5 + 0.5);
  float addW = m * uWaterAmt;
  float addM = m * uPigment * B.a;
  vec3 ks = G.a + addM > 1e-6 ? (G.rgb * G.a + toKS3(B.rgb) * addM) / (G.a + addM) : toKS3(B.rgb);
  float mass = max(0.0, G.a + addM - G.a * uLift * m);
  oWater = vec4(min(W.r + addW, 3.0), max(W.g, min(1.0, W.g + addW * 2.0)), 0.0, 0.0);
  oWPig = vec4(ks, mass);
}`;

/** Paso 1 del agua: corre hacia los vecinos más bajos, con la inclinación del lienzo, y lleva pigmento. */
export const FLOW_FS = `${HEAD}${NOISE}
in vec2 vPos;
uniform sampler2D uWater;
uniform sampler2D uWPig;
uniform sampler2D uPaper;
uniform vec2 uSize;
uniform float uPaperScale;
uniform vec2 uGravity;   // inclinación del lienzo, en píxeles del lienzo (y hacia abajo)
uniform float uRate;
uniform float uRelief;   // cuánto frena el relieve del papel
layout(location = 0) out vec4 oWater;
layout(location = 1) out vec4 oWPig;
vec2 paperHA(ivec2 p) { return texture(uPaper, (vec2(p) + 0.5) / uPaperScale).rg; }
uniform float uDiffuse;   // el pigmento se reparte dentro del agua
uniform float uRetain;    // agua que el papel retiene y no escurre
float flux(float wa, float wb, float ha, float hb, float g, float paperWetB, float absB) {
  float ea = max(0.0, wa - uRetain);
  float eb = max(0.0, wb - uRetain);
  // papel seco es una presa: el agua solo la vence con exceso, y antes en los valles del grano (dedos, chorros)
  float wetGate = smoothstep(0.0, 0.25, paperWetB);
  // la absorción del papel varía en manchas grandes: por ahí se abren pocos chorros, no una cortina
  float th = 0.45 + hb * 0.9 + absB * 1.6;
  float breakIn = smoothstep(th, th + 0.3, ea);
  // de lado casi no avanza (tensión superficial); a favor de la pendiente sí
  float down = clamp(g * 4.0, 0.0, 1.0);
  breakIn *= mix(0.15, 1.0, down);
  float gate = max(wetGate, breakIn);
  float head = (ea + ha * uRelief) - (eb + hb * uRelief) + g * ea * 3.0;
  return uRate * max(0.0, head) * gate;
}
void main() {
  ivec2 p = ivec2(vPos);
  vec4 W = texelFetch(uWater, p, 0);
  vec4 G = texelFetch(uWPig, p, 0);
  float w = W.r;
  vec2 pa = paperHA(p);
  float hp = pa.x;
  ivec2 D[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
  float outW = 0.0;
  float inW = 0.0;
  vec3 inKS = vec3(0.0);
  float inM = 0.0;
  float outShare = 0.0;
  float diffOut = 0.0;
  ivec2 hi = ivec2(uSize) - 1;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(p + D[i], ivec2(0), hi);
    vec4 Wn = texelFetch(uWater, q, 0);
    vec4 Gn = texelFetch(uWPig, q, 0);
    vec2 qa = paperHA(q);
    float hq = qa.x;
    float g = dot(vec2(D[i]), uGravity);
    float fo = w > uRetain ? min(flux(w, Wn.r, hp, hq, g, Wn.g, qa.y), (w - uRetain) * 0.24) : 0.0;
    float fi = Wn.r > uRetain ? min(flux(Wn.r, w, hq, hp, -g, W.g, pa.y), (Wn.r - uRetain) * 0.24) : 0.0;
    outW += fo;
    inW += fi;
    if (Wn.r > 1e-5 && fi > 0.0) {
      float mm = Gn.a * fi / Wn.r;
      inKS += Gn.rgb * mm;
      inM += mm;
    }
    // difusión: el pigmento pasa de donde hay más concentración a donde hay menos, solo por agua
    if (w > 1e-4 && Wn.r > 1e-4) {
      float cp = G.a / w, cn = Gn.a / Wn.r;
      float dm = uDiffuse * min(w, Wn.r) * (cn - cp);
      if (dm > 0.0) { inKS += Gn.rgb * dm; inM += dm; } else { diffOut -= dm; }
    }
  }
  outShare = w > 1e-5 ? min(1.0, outW / w) : 0.0;
  float keepM = max(0.0, G.a * (1.0 - outShare) - diffOut);
  float M = keepM + inM;
  vec3 ks = M > 1e-7 ? (G.rgb * keepM + inKS) / M : G.rgb;
  float nw = max(0.0, w - outW + inW);
  oWater = vec4(nw, max(W.g, smoothstep(0.0, 0.05, nw)), 0.0, 0.0);
  oWPig = vec4(ks, M);
}`;

/** Paso 2 del agua: se evapora (más rápido en la orilla), el pigmento se asienta y granula, y oscurece el borde. */
export const SETTLE_FS = `${HEAD}${KM}${NOISE}
in vec2 vPos;
uniform sampler2D uWater;
uniform sampler2D uWPig;
uniform sampler2D uPaint;
uniform sampler2D uSurf;
uniform sampler2D uPaper;
uniform vec2 uSize;
uniform float uPaperScale;
uniform float uEvap;
uniform float uSettle;
uniform float uGranulation;
uniform float uEdgeDark;
uniform float uPaperDry;
layout(location = 0) out vec4 oWater;
layout(location = 1) out vec4 oWPig;
layout(location = 2) out vec4 oPaint;
layout(location = 3) out vec4 oSurf;
void main() {
  ivec2 p = ivec2(vPos);
  vec4 W = texelFetch(uWater, p, 0);
  vec4 G = texelFetch(uWPig, p, 0);
  vec4 P = texelFetch(uPaint, p, 0);
  vec4 S = texelFetch(uSurf, p, 0);
  float w = W.r;
  if (w <= 1e-6 && G.a <= 1e-6) {
    oWater = vec4(0.0, max(0.0, W.g - uPaperDry), 0.0, 0.0); oWPig = vec4(G.rgb, 0.0); oPaint = P; oSurf = S; return;
  }
  ivec2 hi = ivec2(uSize) - 1;
  float nMin = min(min(texelFetch(uWater, clamp(p + ivec2(1, 0), ivec2(0), hi), 0).r, texelFetch(uWater, clamp(p - ivec2(1, 0), ivec2(0), hi), 0).r),
                   min(texelFetch(uWater, clamp(p + ivec2(0, 1), ivec2(0), hi), 0).r, texelFetch(uWater, clamp(p - ivec2(0, 1), ivec2(0), hi), 0).r));
  float edge = w > 1e-5 ? clamp(1.0 - nMin / w, 0.0, 1.0) : 1.0;
  vec4 paper = texture(uPaper, (vPos + 0.5) / uPaperScale);
  float nw = max(0.0, w - uEvap * (1.0 + 2.5 * edge) * (0.6 + 0.8 * paper.g));
  float settle = uSettle * (1.0 + uGranulation * paper.b * 3.0) + uEdgeDark * edge;
  if (nw <= 1e-4) settle = 1.0;
  float dm = clamp(G.a * settle, 0.0, G.a);
  vec4 outP = P;
  vec4 outS = S;
  if (dm > 1e-6) {
    vec3 pc = fromKS3(G.rgb);
    float amt = clamp(dm * 2.2, 0.0, 1.0);
    outP.rgb = P.a < 1e-3 ? pc : kmMix(P.rgb, P.a, pc, amt);
    outP.a = clamp(P.a + amt * 0.55, 0.0, 1.0);
    outS.b = mix(S.b, 1.0, 0.3);
  }
  oWater = vec4(nw, W.g, 0.0, 0.0);
  oWPig = vec4(G.rgb, G.a - dm);
  oPaint = outP;
  oSurf = outS;
}`;

/** Secado de la pintura húmeda, según el medio (óleo tarda, acrílico vuela). */
export const DRY_FS = `${HEAD}
in vec2 vPos;
uniform sampler2D uSurf;
uniform float uDt;
uniform float uSpeed;
out vec4 oSurf;
void main() {
  vec4 S = texelFetch(uSurf, ivec2(vPos), 0);
  S.g = max(0.0, S.g - uDt * uSpeed * S.b);
  oSurf = S;
}`;

/** Copia simple (para deshacer y para recortar regiones). */
export const COPY_FS = `${HEAD}
in vec2 vPos;
uniform sampler2D uSrc;
uniform vec2 uOffset;
out vec4 o;
void main() { o = texelFetch(uSrc, ivec2(vPos - uOffset), 0); }`;

/** Pone un valor fijo en una región (limpiar, secar todo, mojar todo). */
export const SET_FS = `${HEAD}
in vec2 vPos;
uniform sampler2D uSrc;
uniform vec4 uMul;
uniform vec4 uAdd;
out vec4 o;
void main() { o = texelFetch(uSrc, ivec2(vPos), 0) * uMul + uAdd; }`;

/** Compone capas en caché: las de abajo sobre el papel (color + grosor acumulado) y las de arriba entre sí. */
export const COMP_FS = `${HEAD}${KM}
in vec2 vPos;
uniform sampler2D uAcc;
uniform sampler2D uAccH;
uniform sampler2D uPaint;
uniform sampler2D uSurf;
uniform sampler2D uPaper;
uniform sampler2D uRef;
uniform vec2 uSize;
uniform float uFirst;
uniform float uOpacity;
uniform float uMode;      // 0 = abajo (sobre papel), 1 = arriba
uniform vec3 uPaperColor;
uniform float uPaperScale;
uniform float uRefAlpha;
layout(location = 0) out vec4 oAcc;
layout(location = 1) out vec4 oH;
void main() {
  ivec2 p = ivec2(vPos);
  vec4 P = texelFetch(uPaint, p, 0);
  vec4 S = texelFetch(uSurf, p, 0);
  float a = P.a * uOpacity;
  if (uMode < 0.5) {
    vec4 acc;
    if (uFirst > 0.5) {
      float g = texture(uPaper, (vPos + 0.5) / uPaperScale).r;
      vec3 base = uPaperColor * (0.93 + 0.07 * g);
      if (uRefAlpha > 0.0) base = mix(base, pow(texture(uRef, (vPos + 0.5) / uSize).rgb, vec3(2.2)), uRefAlpha);
      acc = vec4(base, 0.0);
    } else acc = texelFetch(uAcc, p, 0);
    if (a > 1e-3) acc.rgb = kmMix(acc.rgb, 1.0 - a, P.rgb, a);
    acc.a += S.r * uOpacity;
    oAcc = acc;
    oH = vec4(0.0);
  } else {
    vec4 acc = uFirst > 0.5 ? vec4(0.0) : texelFetch(uAcc, p, 0);
    float h = uFirst > 0.5 ? 0.0 : texelFetch(uAccH, p, 0).r;
    if (a > 1e-3) {
      acc.rgb = acc.a < 1e-3 ? P.rgb : kmMix(acc.rgb, acc.a * (1.0 - a), P.rgb, a);
      acc.a = 1.0 - (1.0 - acc.a) * (1.0 - a);
    }
    oAcc = acc;
    oH = vec4(h + S.r * uOpacity, 0.0, 0.0, 0.0);
  }
}`;

/** Combina una capa con la de abajo (pigmento sobre pigmento, grosor sumado). */
export const MERGE_FS = `${HEAD}${KM}
in vec2 vPos;
uniform sampler2D uLowP;
uniform sampler2D uLowS;
uniform sampler2D uUpP;
uniform sampler2D uUpS;
uniform float uLowOp;
uniform float uUpOp;
layout(location = 0) out vec4 oPaint;
layout(location = 1) out vec4 oSurf;
void main() {
  ivec2 p = ivec2(vPos);
  vec4 LP = texelFetch(uLowP, p, 0), LS = texelFetch(uLowS, p, 0);
  vec4 UP = texelFetch(uUpP, p, 0), US = texelFetch(uUpS, p, 0);
  float la = LP.a * uLowOp, ua = UP.a * uUpOp;
  vec3 c = la < 1e-3 ? UP.rgb : (ua < 1e-3 ? LP.rgb : kmMix(LP.rgb, la * (1.0 - ua), UP.rgb, ua));
  float k = clamp(ua * 3.0, 0.0, 1.0);
  oPaint = vec4(c, 1.0 - (1.0 - la) * (1.0 - ua));
  oSurf = vec4(LS.r * uLowOp + US.r * uUpOp, max(LS.g, US.g), mix(LS.b, US.b, k), mix(LS.a, US.a, k));
}`;

/** Presentación: capas de abajo (en caché), la capa activa, el agua, las capas de arriba, y el relieve con luz. */
export const RENDER_FS = `${HEAD}${KM}
in vec2 vUv;
uniform sampler2D uBelow;   // rgb = color compuesto con papel, a = grosor acumulado
uniform sampler2D uAbove;   // rgb = color de las capas de arriba, a = cuánto cubren
uniform sampler2D uAboveH;  // r = grosor de las capas de arriba
uniform sampler2D uPaint;   // capa activa
uniform sampler2D uSurf;
uniform sampler2D uWater;
uniform sampler2D uWPig;
uniform sampler2D uPaper;
uniform vec2 uSize;
uniform vec2 uScreen;
uniform mat3 uView;       // píxel de pantalla -> píxel del lienzo
uniform float uPaperScale;
uniform vec3 uBg;          // lineal
uniform vec3 uLight;       // dirección de la luz
uniform float uRelief;     // cuánto se ve el relieve
uniform float uPaperRelief;
uniform float uShowWet;
uniform float uActiveOp;
out vec4 o;
float paintH(vec2 uv) { return texture(uBelow, uv).a + texture(uSurf, uv).r * uActiveOp + texture(uAboveH, uv).r; }
float heightAt(vec2 c) {
  float h = paintH(c / uSize);
  float ph = texture(uPaper, c / uPaperScale).r;
  return h * uRelief + ph * uPaperRelief * (1.0 - smoothstep(0.0, 0.25, h));
}
vec3 compand(vec3 x) { return mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), x)); }
void main() {
  vec2 sp = vec2(vUv.x, 1.0 - vUv.y) * uScreen;
  vec2 c = (uView * vec3(sp, 1.0)).xy;
  if (any(lessThan(c, vec2(0.0))) || any(greaterThanEqual(c, uSize))) { o = vec4(compand(uBg), 1.0); return; }
  vec2 uv = c / uSize;
  vec4 P = texture(uPaint, uv);
  vec4 S = texture(uSurf, uv);
  vec4 W = texture(uWater, uv);
  vec4 G = texture(uWPig, uv);
  vec4 A = texture(uAbove, uv);
  vec3 base = texture(uBelow, uv).rgb;
  float pa = P.a * uActiveOp;
  if (pa > 1e-3) base = kmMix(base, 1.0 - pa, P.rgb, pa);
  if (G.a > 1e-5) base = kmMix(base, 1.0, fromKS3(G.rgb), clamp(G.a * 2.0, 0.0, 0.9));
  if (A.a > 1e-3) base = kmMix(base, 1.0 - A.a, A.rgb, A.a);
  // relieve: normal del grosor de todas las capas y del grano del papel
  float px = max(1.0, length(uView[0].xy));
  float hx = heightAt(c + vec2(px, 0.0)) - heightAt(c - vec2(px, 0.0));
  float hy = heightAt(c + vec2(0.0, px)) - heightAt(c - vec2(0.0, px));
  vec3 n = normalize(vec3(-hx, -hy, 2.0 * px));
  vec3 L = normalize(uLight);
  float diff = 1.0 + 0.7 * (dot(n, L) - L.z);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float gloss = S.a * (0.25 + 0.75 * S.g) * uActiveOp * (1.0 - A.a) + 0.6 * smoothstep(0.02, 0.3, W.r);
  float spec = pow(max(dot(n, H), 0.0), 60.0) * gloss * 0.35;
  vec3 col = base * diff + spec;
  if (uShowWet > 0.5) col = mix(col, vec3(0.1, 0.35, 0.9), 0.35 * max(S.g * uActiveOp, smoothstep(0.0, 0.2, W.r)));
  o = vec4(compand(clamp(col, 0.0, 1.0)), 1.0);
}`;
