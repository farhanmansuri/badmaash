# BADMAASH — Native Godot 4 Android Project

Apni Marzi... Apna Sheher... — Native **Godot 4.3 Mobile Vulkan** starter powered by the same 3D `.glb` assets from `../public/models/`.

## What's Included
- **Mobile Vulkan Renderer** (`rendering_method = "mobile"`) with **ProceduralSky**, **ACES Filmic tone mapping**, **Glow/Bloom**, **Atmospheric Fog**, and soft **DirectionalLight3D** shadows.
- **3rd-Person Player (`civilian_player.glb`)** with smooth camera-relative movement, jump, and animation playback.
- **Drivable GLB Vehicles** (`cafe_racer.glb`, `auto_rickshaw.glb`, `ferrari.glb`, `motorcycle.glb`) with real wheel spin (`wheel_front` / `wheel_rear`), bike leaning, and Enter/Exit (`RIDE` / `EXIT` button or `F`/`E`).
- **Android Touch UI**: Virtual joystick, `GAS`, `BRK`, `JMP`, `RIDE`, and **360° drag-to-orbit camera**.

## Automatic Cloud APK Build (No PC Needed)
GitHub Actions workflow `.github/workflows/godot-android-apk.yml` automatically copies `public/models/*.glb` into `godot/models/` and builds a downloadable **`BADMAASH-godot-apk`** (`arm64-v8a`).

## Opening in Godot 4 Android Editor
1. Install **Godot Engine 4** from Google Play Store.
2. Clone/download this repo and copy `public/models/` into `godot/models/`.
3. Open `godot/project.godot`.
