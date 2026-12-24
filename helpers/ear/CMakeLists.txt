# Builds gorynych-ear with whisper.cpp from the sources in WHISPER_SOURCE. See packaging/macos/ear.sh.
cmake_minimum_required(VERSION 3.19)
project(gorynych-ear C CXX)

set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
add_subdirectory(${WHISPER_SOURCE} whisper)

add_executable(gorynych-ear main.cpp)
target_compile_features(gorynych-ear PRIVATE cxx_std_17)
target_compile_options(gorynych-ear PRIVATE -Wall -Wextra)
target_include_directories(gorynych-ear SYSTEM PRIVATE ${WHISPER_SOURCE}/examples)
target_link_libraries(gorynych-ear PRIVATE whisper)
