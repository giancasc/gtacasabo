# Samples de audio reales (`assets/audio/sfx/`)

Esta carpeta permite reemplazar progresivamente los efectos procedurales (Web Audio) por archivos de audio reales usando [manifest.json](file:///c:/Users/GABI/Documents/Gta%20casabo/assets/audio/sfx/manifest.json).

> **Sin errores 404 por defecto:** mientras un slot esté vacío (`[]` o `""`), el juego **no intenta descargar nada** y sigue usando automáticamente el sonido procedural actual. Los MP3 de radio, música y audio NPC que ya existen en `assets/audio/` (`bsuv.mp3`, `peugeot_npc*.mp3`, `cash.mp3`, etc.) no se tocan y siguen funcionando igual.

---

## 1. Estructura de carpetas recomendada

Creá estas subcarpetas dentro de `assets/audio/sfx/` a medida que agregues archivos:

```text
assets/audio/sfx/
├── manifest.json          # Registro de samples activos
├── README.md              # Esta guía
├── weapons/               # Disparos, recargas, golpes cuerpo a cuerpo, explosiones
├── impacts/               # Impactos de bala, hitmarkers
├── vehicles/              # Choques, puertas, bocina, backfire, derrape, sirena, hidráulica
├── engines/               # Capas idle / mid / high en loop por categoría de motor
├── movement/              # Pasos, saltos, aterrizajes
├── ui/                    # Clicks, notificaciones, cash, llaves
└── misc/                  # Portones, alarma, breaker, animales, dap, silbato, etc.
```

---

## 2. Cómo activar un sample real

1. Copiá el archivo dentro de la subcarpeta correspondiente (por ejemplo `assets/audio/sfx/weapons/shot_1.ogg`).
2. Editá `assets/audio/sfx/manifest.json` y agregá la **ruta relativa a `basePath` (`assets/audio/sfx/`)**:
   - En `sfx`: podés poner un array de variaciones (`["weapons/shot_1.ogg", "weapons/shot_2.ogg"]`) o un solo string (`"weapons/shot_1.ogg"`). El juego elige variaciones evitando repetir la misma dos veces seguidas y aplica una leve variación aleatoria de tono y volumen.
   - En `loops` y `engines`: usá un string con la ruta del archivo en loop (`"vehicles/skid_loop.ogg"`).
   - También podés reutilizar archivos existentes o externos indicando una ruta que empiece con `assets/`, `/` o `http(s)://` (no se duplica el prefijo `basePath`).
3. Guardá el JSON y recargá el juego (F5). No hace falta tocar ningún archivo `src/*.js`.

Para volver al sonido procedural de un slot, simplemente dejalo otra vez como `[]` o `""`.

### Verificar en consola qué cargó

Con el juego abierto, abrí DevTools (`F12` → Console) y ejecutá:

```js
GameState.hooks.getSampleBankStatus()
```

Te devuelve el estado del loader, cuántos archivos decodificaron (`totalDecoded`), qué `loadedSlots`, `loadedLoops` y `loadedEngines` quedaron activos y si hubo alguna URL con error (`failedUrls`).

---

## 3. Formato y preparación de archivos

- **Formato ideal:** `.ogg` (Opus o Vorbis), **44.1 kHz o 48 kHz**, **mono** para SFX y sonidos 3D (así el paneo estéreo funciona limpio).
- **Alternativa universal:** `.mp3` (buena compatibilidad en todos los navegadores).
- **Solo para pruebas:** `.wav` (pesa mucho y tarda más en cargar).
- **Niveles:** normalizar picos a **-1 dB** (sin clipping).
- **Disparos e impactos:** recortar **todo el silencio inicial** (0 ms antes del transiente) para que se sientan instantáneos.
- **Loops (`skid`, `siren`, `engines`):** deben ser **seamless loops** (que el final empalme con el inicio en cruce por cero o con crossfade corto, sin *clicks* ni silencios).

---

## 4. Prioridades y guía de todos los slots

### Prioridad ALTA — Mayor impacto en cómo se siente el juego

#### `sfx` (armas, impactos clave y vehículos)

| Slot | Variaciones | Duración sugerida | Qué buscar |
| --- | --- | --- | --- |
| `shot` | 2–4 | 0.4–1.0 s | Disparo de pistola 9 mm / Glock seco con cola corta |
| `smg` | 2–4 | 0.15–0.4 s | Disparo corto de subfusil / MP5 (se dispara rápido) |
| `ak` | 2–4 | 0.35–0.8 s | Disparo potente de rifle 7.62 / AK-47 |
| `shotgun` | 2–3 | 0.6–1.4 s | Escopetazo grave con cuerpo |
| `shotgunPump` | 1–2 | 0.35–0.6 s | Sonido mecánico *chk-chk* de corredera de escopeta |
| `explosion` | 2–3 | 1.5–3.5 s | Explosión con golpe grave y escombros |
| `hitmarker` | 1–2 | 0.05–0.15 s | *Tick* corto y seco de impacto normal |
| `hitmarkerHead` | 1–2 | 0.08–0.2 s | *Ding / crunch* agudo y claro para headshot |
| `bulletImpact_concrete` | 2–4 | 0.15–0.4 s | Impacto/astillado de bala en concreto o pared |
| `bulletImpact_metal` | 2–4 | 0.15–0.45 s | Golpe metálico / rebote corto en chapa |
| `bulletImpact_glass` | 2–3 | 0.2–0.6 s | Rotura / esquirlas de vidrio |
| `crashLight` | 2–3 | 0.4–0.9 s | Toque / abolladura leve de chapa y paragolpes |
| `crashHeavy` | 2–3 | 0.8–1.8 s | Choque fuerte de autos con metal y vidrios |
| `horn` | 1 | 0.5–1.5 s | Bocina de auto limpia (un toque corto/medio) |
| `backfire` | 2–4 | 0.15–0.5 s | *Pop / bang* de escape deportivo |

#### `loops` (bucle continuo)

| Slot | Variaciones | Duración sugerida | Qué buscar |
| --- | --- | --- | --- |
| `skid` | 1 loop | 1.5–3.5 s | Chirrido de neumáticos derrapando sobre asfalto (*seamless loop*) |
| `siren` | 1 loop | 2.0–4.5 s | Sirena policial limpia sin reverberación exagerada (*seamless loop*) |

#### `engines` (cada categoría admite capas `idle`, `mid`, `high`)

Podés cargar 1, 2 o las 3 capas por categoría (el sistema hace crossfade automático según RPM y acelerador). Lo ideal son **3 loops estables de 2–5 s** cada uno (RPM constantes, sin acelerar durante el clip).

| Categoría | Vehículos que la usan | Capas | Qué buscar |
| --- | --- | --- | --- |
| `v10` | Lambo, Huracán, Pagani | `idle`, `mid`, `high` | V10/exótico agudo y agresivo en altas vueltas |
| `v8` | Corvette, CLE53, SL R129, BMW M1 | `idle`, `mid`, `high` | V8 / deportivo grave y ronco |
| `car` | Patrulla, Saveiro, tráfico general | `idle`, `mid`, `high` | Motor 4 cilindros de calle suave |
| `moto` | GSX-R, Vespa | `idle`, `mid`, `high` | Moto de alta revolución (equilibrada para ambos rodados) |
| `yukon` | Yukon, Bentley, Rolls | `idle`, `mid`, `high` | SUV grande / berlina de lujo grave y contenida |
| `truck` | Camión | `idle`, `mid`, `high` | Diésel pesado grave |
| `bus` | Ómnibus | `idle`, `mid`, `high` | Motor diésel de bus / colectivo |
| `electric` | Eléctrico | `idle`, `mid`, `high` | Zumbido sutil de inversor/motor eléctrico |

### Prioridad MEDIA — Mejoran mucho la sensación táctil

| Slot | Variaciones | Duración sugerida | Qué buscar |
| --- | --- | --- | --- |
| `empty` | 1–2 | 0.08–0.2 s | *Click* metálico de cargador vacío / percutor en seco |
| `bulletImpact_tire` | 2–3 | 0.12–0.35 s | Impacto sordo en goma / neumático |
| `bulletImpact_wood` | 2–3 | 0.15–0.4 s | Impacto de bala en madera |
| `bulletImpact_dirt` | 2–3 | 0.15–0.35 s | Impacto seco en tierra / arena |
| `swing` | 2–3 | 0.15–0.35 s | *Whoosh* rápido de golpe al aire |
| `uppercutSwing` | 1–2 | 0.25–0.45 s | *Whoosh* más pesado/grave de gancho |
| `uppercutHit` | 1–2 | 0.2–0.5 s | Impacto fuerte y contundente de uppercut |
| `bat` | 2–3 | 0.2–0.4 s | *Whoosh* de bate de béisbol |
| `batHit` | 2–3 | 0.15–0.45 s | Golpe seco de bate (madera/aluminio contra cuerpo) |
| `punch` | 2–4 | 0.1–0.28 s | Piña / golpe cuerpo a cuerpo seco |
| `ouch` | 2–3 | 0.2–0.55 s | Quejido breve de daño recibido |
| `knife` | 1–2 | 0.15–0.35 s | Corte / tajo rápido de cuchillo |
| `stepHard` | 3–6 | 0.08–0.2 s | Pasos sobre asfalto, vereda o concreto |
| `stepSoft` | 3–6 | 0.08–0.22 s | Pasos sobre pasto o tierra |
| `jump` | 1–2 | 0.12–0.3 s | Impulso / roce de ropa y zapatillas al saltar |
| `land` | 2–3 | 0.15–0.4 s | Aterrizaje / caída sobre el suelo |
| `doorOpen` | 1–2 | 0.25–0.6 s | Apertura de puerta de auto común |
| `doorClose` | 1–2 | 0.25–0.55 s | Cierre *thud* de puerta de auto común |
| `doorOpenHeavy` | 1–2 | 0.35–0.8 s | Apertura de puerta pesada (SUV/camión) |
| `doorCloseHeavy` | 1–2 | 0.35–0.75 s | Cierre grave de puerta pesada |
| `doorOpenBus` | 1–2 | 0.5–1.3 s | Apertura neumática (*pssh*) de puerta de ómnibus |
| `doorCloseBus` | 1–2 | 0.5–1.2 s | Cierre neumático de puerta de ómnibus |

### Prioridad BAJA — Detalles, entorno y UI

| Slot | Variaciones | Duración sugerida | Qué buscar |
| --- | --- | --- | --- |
| `gatePush` | 1–2 | 0.3–0.9 s | Chirrido / roce metálico de reja o portón manual |
| `electricGate` | 1–2 | 0.8–2.2 s | Motor de portón eléctrico deslizante |
| `garageMotor` | 1–2 | 1.0–2.5 s | Motor / cadenas de portón de garaje |
| `boom` | 1–2 | 0.4–1.0 s | Golpe grave cinematográfico / sub-drop |
| `cash` | 1–2 | 0.25–0.6 s | *Cha-ching* / billetes cobrando plata |
| `notif` | 1–2 | 0.15–0.45 s | Aviso corto limpio de notificación |
| `launch` | 1 | 0.6–1.5 s | Sonido de arranque / entrada al juego |
| `click` | 1–2 | 0.04–0.12 s | Click sutil de botón de menú / UI |
| `roar` | 1–2 | 0.7–1.8 s | Rugido breve (bestia / acelerada dramática) |
| `meow` | 1–2 | 0.3–0.8 s | Maullido de gato |
| `breaker` | 1–2 | 0.15–0.4 s | Disyuntor / llave térmica cayendo |
| `forceDoor` | 1–2 | 0.4–0.9 s | Forcejeo / patada contra puerta trabada |
| `locked` | 1–2 | 0.15–0.35 s | Manija / cerradura trabada |
| `keyPickup` | 1–2 | 0.2–0.5 s | Tintineo de llaves al agarrarlas |
| `alarm` | 1–2 | 0.8–2.5 s | Alarma de auto o edificio |
| `hydraulic` | 1–2 | 0.3–0.8 s | Pistonazo / compresor de suspensión hidráulica |
| `whistle` | 1–2 | 0.25–0.6 s | Silbato corto (árbitro / policía) |
| `dap` | 1–2 | 0.15–0.45 s | Choque de palmas (*dap*) |

---

## 5. Ejemplo completo de `manifest.json` con archivos reales

```json
{
  "version": 1,
  "basePath": "assets/audio/sfx/",
  "sfx": {
    "shot": ["weapons/pistol_1.ogg", "weapons/pistol_2.ogg"],
    "smg": ["weapons/smg_1.ogg", "weapons/smg_2.ogg"],
    "ak": ["weapons/ak_1.ogg", "weapons/ak_2.ogg"],
    "shotgun": ["weapons/shotgun_1.ogg"],
    "shotgunPump": ["weapons/shotgun_pump.ogg"],
    "empty": ["weapons/empty_click.ogg"],
    "bulletImpact_concrete": ["impacts/concrete_1.ogg", "impacts/concrete_2.ogg"],
    "bulletImpact_metal": ["impacts/metal_1.ogg", "impacts/metal_2.ogg"],
    "bulletImpact_glass": ["impacts/glass_1.ogg"],
    "bulletImpact_tire": [],
    "bulletImpact_wood": [],
    "bulletImpact_dirt": [],
    "explosion": ["weapons/explosion_1.ogg", "weapons/explosion_2.ogg"],
    "hitmarker": ["impacts/hitmarker.ogg"],
    "hitmarkerHead": ["impacts/hitmarker_head.ogg"],
    "swing": [],
    "uppercutSwing": [],
    "uppercutHit": [],
    "bat": [],
    "batHit": [],
    "stepHard": ["movement/step_hard_1.ogg", "movement/step_hard_2.ogg", "movement/step_hard_3.ogg"],
    "stepSoft": ["movement/step_soft_1.ogg", "movement/step_soft_2.ogg"],
    "jump": [],
    "land": ["movement/land_1.ogg"],
    "crashLight": ["vehicles/crash_light_1.ogg", "vehicles/crash_light_2.ogg"],
    "crashHeavy": ["vehicles/crash_heavy_1.ogg"],
    "doorOpen": ["vehicles/door_open.ogg"],
    "doorClose": ["vehicles/door_close.ogg"],
    "doorOpenHeavy": [],
    "doorCloseHeavy": [],
    "doorOpenBus": [],
    "doorCloseBus": [],
    "gatePush": [],
    "electricGate": [],
    "garageMotor": [],
    "horn": ["vehicles/horn.ogg"],
    "boom": [],
    "punch": ["weapons/punch_1.ogg", "weapons/punch_2.ogg"],
    "cash": ["ui/cash.ogg"],
    "ouch": [],
    "notif": ["ui/notif.ogg"],
    "launch": [],
    "click": ["ui/click.ogg"],
    "roar": [],
    "meow": [],
    "knife": [],
    "breaker": [],
    "forceDoor": [],
    "locked": [],
    "keyPickup": [],
    "alarm": [],
    "hydraulic": [],
    "whistle": [],
    "dap": [],
    "backfire": ["vehicles/backfire_1.ogg", "vehicles/backfire_2.ogg"]
  },
  "loops": {
    "skid": "vehicles/skid_loop.ogg",
    "siren": "vehicles/siren_loop.ogg"
  },
  "engines": {
    "v10": {
      "idle": "engines/v10_idle.ogg",
      "mid": "engines/v10_mid.ogg",
      "high": "engines/v10_high.ogg"
    },
    "v8": {
      "idle": "engines/v8_idle.ogg",
      "mid": "engines/v8_mid.ogg",
      "high": "engines/v8_high.ogg"
    },
    "car": { "idle": "", "mid": "", "high": "" },
    "moto": { "idle": "", "mid": "", "high": "" },
    "yukon": { "idle": "", "mid": "", "high": "" },
    "truck": { "idle": "", "mid": "", "high": "" },
    "bus": { "idle": "", "mid": "", "high": "" },
    "electric": { "idle": "", "mid": "", "high": "" }
  }
}
```

---

## 6. Fuentes gratuitas recomendadas

Revisá siempre la licencia específica de cada archivo antes de publicar el juego:

- **Freesound.org** — usá el filtro **Creative Commons 0 (CC0)** para audios libres de atribución.
- **OpenGameArt.org** — packs de SFX para juegos (revisar si es CC0, CC-BY, etc.).
- **Sonniss GDC Game Audio Bundle** — colecciones anuales enormes de SFX de alta calidad (libres de regalías según su licencia).
- **Pixabay Audio** — buscador cómodo de efectos y ambientes gratuitos (verificar licencia de Pixabay para distribución).

---

## 7. Recortar y convertir rápido con `ffmpeg`

Si bajaste un audio largo en `.wav` o `.mp3` y querés pasarlo a `.ogg` mono, recortar el tramo útil y eliminar silencio inicial:

```bash
# Recortar desde 0.12s por 0.6s, convertir a mono 48 kHz OGG Vorbis y normalizar
ffmpeg -i entrada.wav -ss 0.12 -t 0.60 -ac 1 -ar 48000 \
  -af "silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-16:TP=-1:LRA=11" \
  -c:a libvorbis -q:a 5 weapons/shot_1.ogg
```

Para un **loop de motor** (sin `silenceremove`, solo recortando un tramo de RPM estables):

```bash
ffmpeg -i v10_raw.wav -ss 2.0 -t 3.0 -ac 1 -ar 48000 \
  -c:a libvorbis -q:a 5 engines/v10_mid.ogg
```

> Tip: si preferís hacerlo visualmente, **Audacity** permite ver el cruce por cero, recortar el silencio inicial al milisegundo, normalizar a `-1 dB` y exportar directo a `.ogg`.
