// Ejemplo: node examples/consulta.mjs 40.0 -3.0 60
import { consultarZonas } from '../dist/index.js';

const [lat, lon, altura] = process.argv.slice(2).map(Number);
const r = await consultarZonas({ lat: lat || 40.0, lon: lon || -3.0, alturaM: altura || 60 });

console.log(`Resultado: ${r.resultado}`);
for (const z of r.zonas) {
  const afecta = z.afecta_a_tu_altura === null ? 'compruébalo' : z.afecta_a_tu_altura ? 'AFECTA' : 'no afecta';
  console.log(`- ${z.nombre ?? z.id} (${z.capa}${z.general ? ', aviso general' : ''}) → ${afecta}`);
}
for (const a of r.acciones) console.log(`  · ${a}`);
console.log(`\n${r.aviso_legal}`);
