#!/usr/bin/env bash
# Compila libLiteRtDispatch_Samsung.so (NPU Exynos). Google no la publica precompilada.
# Se ejecuta dentro de Docker; ver compilar-npu-samsung.ps1.
set -euo pipefail

# Revisión de LiteRT fijada por LiteRT-LM 0.19.1; ambos deben coincidir.
LITERT_REF=dcb657e8a537b2dc944e53e14c7eb43bcd9ededa
NDK=android-ndk-r28c
WORK=/work

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -qq -y --no-install-recommends build-essential cmake git curl unzip ca-certificates python3 patchelf >/dev/null

mkdir -p "$WORK" && cd "$WORK"
if [ ! -d "$NDK" ]; then
  curl -fsSL -o ndk.zip "https://dl.google.com/android/repository/$NDK-linux.zip"
  unzip -q ndk.zip && rm ndk.zip
fi
export ANDROID_NDK_HOME="$WORK/$NDK"

SRC="$WORK/LiteRT-$LITERT_REF"
if [ ! -d "$SRC" ]; then
  curl -fsSL --retry 5 -o litert.tar.gz "https://github.com/google-ai-edge/LiteRT/archive/$LITERT_REF.tar.gz"
  tar -xzf litert.tar.gz && rm litert.tar.gz
fi

# La librería de ejecución no usa el SDK de compilación de Samsung (LiteCore):
# se quita esa dependencia para no necesitar descargarlo.
cd "$SRC/litert/vendors/samsung"
sed -i '/^# AI LiteCore Manager library/,/^# Add subdirectories/{/^# Add subdirectories/!d}' CMakeLists.txt
sed -i '/add_subdirectory(compiler)/d' CMakeLists.txt
sed -i '/samsung_ai_litecore_manager/d' dispatch/CMakeLists.txt
mkdir -p "$WORK/sin-litecore" && touch "$WORK/sin-litecore/graph_wrapper_api.h"

cd "$SRC/litert"
cmake --preset android-arm64 \
  -DLITERT_ENABLE_ALL_VENDORS=OFF -DLITERT_ENABLE_SAMSUNG=ON \
  -DLITERT_ENABLE_GPU=OFF -DTFLITE_ENABLE_GPU=OFF \
  -DLITECORE_HEADERS_DIR="$WORK/sin-litecore"
cmake --build cmake_build_android_arm64 --target dispatch_api_samsung_so -j"$(nproc)"

lib=$(find cmake_build_android_arm64 -name libLiteRtDispatch_Samsung.so | head -n 1)
temporal=$(mktemp /salida/libLiteRtDispatch_Samsung.so.XXXXXX)
trap 'rm -f "$temporal"' EXIT
"$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip --strip-unneeded "$lib" -o "$temporal"
# Queda enlazada con libLiteRt.so sin usar ningún símbolo, y esa librería no va en el APK.
patchelf --remove-needed libLiteRt.so "$temporal"
mv -f "$temporal" /salida/libLiteRtDispatch_Samsung.so
ls -l /salida/libLiteRtDispatch_Samsung.so
