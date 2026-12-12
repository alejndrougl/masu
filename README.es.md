# Masu 升

**Pruébalo sin instalar nada: https://alejndrougl.github.io/masu/app/** (la primera vez descarga los modelos, cerca de 1 GB, y el navegador los guarda; tus imágenes siguen sin salir de tu computadora). El **Taller** de pintura está en https://alejndrougl.github.io/masu/.

Cuadrícula y análisis de imagen para pintar por cuadrantes. *Masu* es cada casilla de una cuadrícula en japonés.

Corre completo en tu computadora: las imágenes no salen de ella y, ya instalado, funciona sin internet.

## Abrir

Doble clic en **`Abrir Masu.bat`**. La primera vez instala todo y baja los modelos (cerca de 1 GB).

## Taller: pintar con mezcla de pigmento real

`taller.html` (botón **Taller**) es una app de pintura que corre sola, en iPad con Apple Pencil o en la computadora, y no necesita los modelos. **Pruébalo:** https://alejndrougl.github.io/masu/ — en el iPad ábrelo en Safari y usa *Compartir → Agregar a inicio* para tenerlo a pantalla completa y sin internet.

- **Los colores se mezclan como pigmento, no como luz.** Kubelka-Munk en 38 longitudes de onda, con los datos de [Spectral.js](https://github.com/rvanwijnen/spectral.js) (MIT): azul y amarillo dan verde, no gris.
- **Medios con su propia física:** óleo (arrastra lo húmedo, surcos de cerda, seca lento), óleo difuminado, acrílico (cubre y seca en segundos), gouache (mate, se reactiva, escurre con mucha agua), acuarela y tinta aguada (se expanden, granulan, oscurecen el borde), espátula, pincel seco, difuminador, pincel de agua y borrador.
- **Relieve y luz:** el grosor de la pintura es un relieve iluminado; el óleo húmedo brilla.
- **Agua que escurre:** inclina el lienzo y el exceso de agua forma chorros; seca o moja toda la hoja.
- **Pincel sucio:** con "Limpiar el pincel en cada trazo" apagado, el pincel guarda el color que recogió.
- Paleta para mezclar, tubos, gotero, ventana de referencia y calco, lienzo de lino y algodón, papeles de acuarela y tabla con gesso. Presión e inclinación del Apple Pencil; gestos de Procreate (dos dedos deshacen, tres rehacen, pellizco acerca y gira).

## Qué hace

| Tecla | Modo | Para qué |
| --- | --- | --- |
| 1 | Lectura | Resumen de la imagen y recomendaciones; cada hallazgo lleva a su herramienta |
| 2 | Lienzo | Primero eliges el lienzo (medidas comunes o personalizadas) y luego acomodas la foto: llenarlo y recortar, o meter la foto completa y dejar bordes, con el ancho exacto de la foto y cada borde en cm. O ajustar el lienzo a la foto |
| 3 | Cuadros | Cuadrícula en cm o pulgadas con la medida exacta que escribas, por número de cuadros o en rombos, regla en cm en los bordes y lectura de cada cuadro |
| 4 | Valores | Zonas, escala de 3 a 11 valores, notan, entrecerrar los ojos, histograma y espectrograma |
| 5 | Color | Temperatura, saturación, bordes duros y suaves, armonía, gotero y recetas de mezcla con tus tubos |
| 6 | Sujetos | Rostros humanos, anime, caras de animal, cabezas cubiertas, manos, pies y objetos; guías del rostro y bola de Loomis |
| 7 | Composición | Identifica el esquema entre 10 (tercios, áurea, espiral, diagonal, triángulo, centrada, simetría, curva, líneas que convergen, horizonte), lo dibuja y reencuadra para acercarte a él |
| P | Perspectiva | Puntos de fuga, horizonte, tipo de lente y líneas de fuga marcadas; detecta si las rectas se doblan (ojo de pez) y dibuja las fugas sobre curvas, con control Automático, Rectas o Curvas; los puntos se arrastran y se pueden agregar a mano. La profundidad juzga cada fuga, porque al avanzar hacia ella la escena siempre se aleja, y encuentra la fuga en lugares sin rectas, como un bosque o una columnata |
| L | Luz | De dónde viene cada luz, con sus rayos dibujados hasta donde tocan la figura: luz principal, relleno, rebote y contraluz, aunque haya más de una. Marca el terminador (donde la forma se voltea y empieza la sombra), la sombra propia rayada, la sombra arrojada en azul, los acentos donde no entra luz, los brillos y el borde encendido por una luz de atrás. Dice qué tan duro es el borde de la sombra, si hay luz reflejada y si la sombra es más fría o más cálida que la luz, y lo traduce a un orden para pintar. Tres vistas: sobre la foto, en zonas medidas, o en yeso (el volumen solo, bajo esas luces). **Probar otra luz**: arrastra el sol o mueve los controles y Masu marca dónde cortaría la sombra sobre el volumen, también en un dibujo de color plano |
| 8 | Construcción | Diez niveles que se suman, de la idea al dibujo: gesto (línea de acción, ritmos de brazos y piernas, hombros y caderas), esqueleto con sus proporciones, masas (caja torácica como huevo, pelvis como cuenco y el tronco que se aprieta de un lado y se estira del otro), volúmenes y solapes (cada parte con la forma que mide en esta figura: lo de adelante tapa a lo de atrás y las líneas que rodean la forma dicen hacia dónde va), formas anatómicas con sus masas (deltoides, cuádriceps, gemelo, clavículas), planos tallados sobre esas formas, encaje en rectas, contorno limpio, notan en dos valores (las masas claras y oscuras, como al entrecerrar los ojos), y dibujo final (que avisa que deja solo la figura y permite conservar el fondo). Los pasos 1 a 4 se dibujan como a mano, con tres pesos de línea (construcción tenue, forma firme, contorno con peso), y cambian con el **estilo**: realista, anime, caricatura (cartoon), caricatura de retrato, concept y pintura (que trae la luz leída: terminador y sombra fría sobre cada volumen), más cuánto se exagera y cuánto se simplifica. Las manos se arman de sus 21 puntos: palma en caja, pulgar en cuña, dedos como tubos y el arco de los nudillos. Para comparar, el cuerpo también se puede ver con figuras, cilindros, frijol o cajas, y la cabeza con siete métodos: Loomis, anime, Reilly, Asaro, cráneo (el hueso bajo la cara: cuencas, pómulo, hueco de la nariz, cilindro de los dientes, mandíbula y los puntos donde el hueso queda bajo la piel), músculos (qué jala a qué en cada gesto) y proporciones medidas. **Pliegues de la ropa** busca los que la imagen ya trae y los nombra por lo que los causa (de tensión, de tubo, en zigzag, media llave, en espiral, de pañal, de caída, inerte), señala los puntos de los que tira la tela y, si hay tela que cuelga, su borde de abajo y de dónde cuelga cada cresta. **Pose rápida** pone un reloj de 30 segundos a 10 minutos: dibujas viendo solo la foto y al terminar comparas con la línea de acción. Lee primero qué hay (cuerpo completo, medio cuerpo, busto, cabeza, mano, pie, animal, objeto o un lugar) y construye solo eso. En una persona, contornos, cintas y planos se leen de una malla 3D ajustada a la figura; lo que lleva en la mano (una espada, un paraguas) entra en su dibujo. En un lugar sin figura principal los diez pasos van de la dirección y la estructura a las masas de valor, el color y el detalle, y un dibujo a línea se reconstruye por el centro de su tinta. En los pasos 3 y 4, cada parte (tórax, abdomen, pelvis, cuello, brazo, antebrazo, mano, muslo, pierna y pie) tiene más de 30 figuras: óvalos, rombos, romboides, trapecios, conos que empiezan anchos o delgados, husos, curvas en S. Masu mide el ancho real de esa parte y usa la que mejor calza; en **Figuras** puedes cambiarla, ajustar el grosor y decidir dónde es más ancha. **Flujo del movimiento** dibuja por fuera de brazos y piernas hacia dónde va la pose. Con **Mover articulaciones** cada punto se mueve y la forma lo sigue: muñecas y tobillos con dos huesos, cadera con los pies fijos. Ojos, nariz y boca se ven de cerca con su propia construcción. Se guarda como hoja de 10 pasos |
| 9 | Figuras | Separa a los personajes; toca cualquier cosa para recortarla |
| 0 | Encaje | Envolvente en rectas, bloques por parte en orden, contorno anguloso e interior con traslapes y manchas de valor |
| - | Simplificar | Manchas, planos, tinta, pintar por números y proceso en cuatro pasos |
| = | Pintar | Avance, orden y dificultad de cada cuadro, técnica, pintura necesaria, comparar con tu pintura |

Otras teclas: **G** cuadrícula · **O** (mantener) foto original · **M** espejo · **I** de cabeza · **R** regla · **F** pantalla para pintar · **?** ayuda. En Cuadros, las **flechas** cambian de cuadro y **espacio** lo marca como pintado. La rueda del ratón acerca la imagen; doble clic la regresa.

**Imprimir** ofrece la vista actual, tamaño real repartido en hojas carta o A4, y un cuaderno de trabajo.

Cada proyecto se guarda solo: al volver, Masu ofrece seguir con los últimos.

## Qué tan confiable es

Masu calcula, no adivina: si algo no se encuentra, lo dice. Aun así:

- Las recetas de mezcla usan un modelo aproximado de pigmento. Pruébalas antes en la paleta.
- Las horas y los mililitros son estimaciones para planear, no medidas.
- Reconoce 80 tipos de objeto; lo demás no lo nombra, pero puedes recortarlo con un toque.
- La perspectiva depende de que haya rectas o un fondo claro. Corrige los puntos arrastrándolos: no es una medición. Si Masu lee mal el lente, Rectas o Curvas mandan sobre lo detectado.
- Las tres fugas de una imagen curva pueden salir de una sola dirección bien leída: las otras dos se marcan como calculadas.
- Masu solo dibuja lo que tiene evidencia: una articulación fuera de la figura no cuenta, y si el cuerpo está tapado construye lo que sí se ve (la cabeza, una mano). Por eso una pierna muy escorzada puede no aparecer.
- El cuerpo 3D es el de un adulto promedio: en un personaje de cabeza grande o con un gran angular el tronco queda más angosto que la silueta. La silueta real siempre se muestra debajo.
- Las masas de un lugar salen de valor y color, no de saber qué objeto es cada una. Un edificio se endereza hacia sus fugas, pero un árbol sigue siendo una mancha.
- Un dibujo muy chico da líneas con escalones: no hay más detalle que leer.
- Una mano escondida, un puño visto de frente o un dibujo muy suelto dan dedos aproximados. Los animales de frente o tapados, las aves y los peces se construyen por masas y silueta.
- Los rasgos de un rostro anime muy girado se ajustan a los ojos: nariz y boca quedan como propuesta.
- La dirección de la cara es más precisa en rostros humanos; en anime, máscaras y animales es aproximada.
- La medida en cabezas no sirve con escorzo, y Masu lo avisa.
- La luz se lee de cómo cambia la claridad sobre la forma. Es firme en una foto o un render con sombra clara, y débil con ropa estampada, pelaje de varios colores o luz muy pareja: Masu dice qué tan segura es la lectura, y si la ves venir de otro lado, arrastra el sol. Qué tan de frente viene es lo menos preciso.
- Un dibujo de color plano o a tinta no tiene sombra que leer, y Masu lo dice en lugar de inventar una luz. En un lugar sin figura principal solo afirma de qué lado está el sol, por la claridad del cielo.
- La sombra arrojada se separa de la propia comparando contra el volumen: es una propuesta. La sombra sobre el suelo solo se marca si es una mancha limpia junto a la base de la figura.
- Los pliegues son los que ya se ven en la imagen, clasificados con el esqueleto. Un estampado de rayas del mismo color puede pasar por pliegue, y lo que la figura sostiene (un paraguas) cuenta como tela suelta.

## Desarrollo

```
npm install
npm run setup     # modelos y motores WASM en public/
npm run dev       # desarrollo
npm test          # pruebas del núcleo
npm run build     # versión final en dist/
npm start         # sirve dist/
```

`dev/flow.mjs` recorre la aplicación en un navegador real (necesita `npm run dev -- --port 5199`). Otras herramientas de `dev/`: `banco.mjs` (cada imagen por los 10 niveles, calce y Perspectiva, en claro u oscuro; es la prueba de `ejemplos/`), `recorte.mjs` (cada paso del recorte), `mover.mjs` (arrastrar articulaciones con el ratón), `figuras.mjs` (el selector de figuras), `niveles.mjs` (los 10 niveles), `fugas.mjs` (qué fugas confirma la profundidad), `partes.mjs` y `rig.mjs` (partes y esqueleto sobre la imagen), `pestanas.mjs` (cada pestaña), `luz.mjs` (el modo Luz en sus tres vistas, y guarda lo que recibió el lector), `pliegues.mjs` (pliegues, cráneo y músculos).

El banco de luz corre sin navegador sobre lo que guardó `luz.mjs`: `powershell -File dev/luzbanco.ps1 carpeta` deja una imagen por entrada con zonas, terminador y luces. En esta PC `npm test` hay que correrlo desde PowerShell: desde Git Bash, Vitest falla por la letra de la unidad.

Las fuentes consultadas están en [FUENTES.md](FUENTES.md).

## Modelos

| Uso | Modelo |
| --- | --- |
| Rostros reales y caras de animal | deepghs/real_face_detection |
| Rostros y personajes anime | deepghs/anime_face_detection, anime_person_detection |
| Separar dibujo de foto | deepghs/anime_real_cls |
| Pose, manos, pies y cara en cualquier estilo | DWPose |
| Puntos faciales finos, objetos | MediaPipe FaceLandmarker, EfficientDet |
| Manos en foto, con profundidad | MediaPipe HandLandmarker |
| Manos en dibujo, y las que nadie más ve | deepghs/anime_hand_detection + RTMPose Hand |
| Ojos y rasgos de un rostro dibujado | deepghs/anime_eye_detection + CFA (anime_face_landmark_detection) |
| Patas, lomo y cola de animales | ViTPose++ APT-36K |
| Qué es cada parte del cuerpo | SegFormer B2 clothes (ATR) |
| Qué es cada parte de la cara | SegFormer face-parsing (CelebAMask-HQ) |
| Recorte de figuras | SlimSAM |
| Profundidad de la escena | Depth Anything v2 |

## Modelos y licencias

El Taller usa los datos espectrales de Spectral.js (MIT, Ronald van Wijnen).

Masu solo usa modelos en tu computadora. Tres de los que descarga `npm run setup` son de terceros y conviene saber sus términos:

- **InstantHMR medium** (cuerpo 3D): CC BY-NC 4.0, solo uso no comercial. Si Masu llega a venderse hay que cambiarlo por `instanthmr-medium-commercial.onnx` (Apache-2.0, algo menos preciso).
- **MHR body**: Apache-2.0.
- **IS-Net anime** (recorte de ilustración): Apache-2.0.
- **Informative Drawings** (línea artística): exportación de la comunidad; revisa su repositorio antes de un uso comercial.
- **RTMPose Hand** y **ViTPose++**: Apache-2.0.
- **Face parsing**: su autor lo ofrece para investigación y educación, no comercial. El de cuerpo (SegFormer clothes) revisa su ficha antes de un uso comercial.
- **CFA** (rasgos anime): el repositorio original no declara licencia, así que solo sirve para uso personal. Es opcional y no se descarga: `public/models/anime_marks.onnx` se convierte con `scripts/anime-marks.py`. Sin él Masu sigue encontrando los ojos del dibujo.
