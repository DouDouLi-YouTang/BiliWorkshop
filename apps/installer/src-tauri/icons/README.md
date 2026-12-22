# Installer icons

`app-icon.svg` is the original BiliWorkshop installer icon (MIT-licensed, part of this project). It is the source artwork for the raster icons and the Windows `.ico` in this directory.

The PNG/ICO/ICNS files were generated from `app-icon.svg` with the Tauri CLI icon generator:

```powershell
cd apps/installer
npx tauri icon src-tauri/icons/app-icon.svg -o src-tauri/icons
```

`tauri icon` produces `32x32.png`, `64x64.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`, `icon.icns`, `icon.png`, the `Square*Logo.png` tiles, and `StoreLogo.png`. Only `32x32.png`, `128x128.png`, `128x128@2x.png`, and `icon.ico` are referenced by `tauri.conf.json` `bundle.icon`; the remaining files are kept for other Windows/desktop packaging targets.

There is currently no checked-in script that regenerates these files automatically. If you cannot run the Tauri CLI, export the same sizes from `app-icon.svg` manually (1024x1024 source, keep transparency) and keep the filenames unchanged. Re-run the command above after editing `app-icon.svg`.
