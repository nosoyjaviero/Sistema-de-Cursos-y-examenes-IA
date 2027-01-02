cmake_minimum_required(VERSION 3.22.1)
project(transcripcion C CXX)

include(FetchContent)

set(BUILD_SHARED_LIBS ON)
set(GGML_NATIVE OFF)
set(GGML_OPENMP OFF)
set(WHISPER_BUILD_TESTS OFF)
set(WHISPER_BUILD_EXAMPLES OFF)
set(WHISPER_BUILD_SERVER OFF)

# En arm64 se compila una variante por generación de CPU y se elige al arrancar:
# sin dotprod/fp16 Whisper es varias veces más lento.
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(GGML_BACKEND_DL ON)
    set(GGML_CPU_ALL_VARIANTS ON)
endif()

FetchContent_Declare(whisper
    URL https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.9.6.tar.gz
    URL_HASH SHA256=7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445
)
FetchContent_MakeAvailable(whisper)

add_library(transcripcion SHARED transcripcion.cpp)
target_link_libraries(transcripcion whisper ggml log)
