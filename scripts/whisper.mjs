// Construit le moteur de transcription (whisper.cpp, licence MIT) pour Windows, dans out/voix. Usage : node scripts/whisper.mjs
// Trois versions : « rapide » (AVX2), « courante » (SSE4.2 : Celeron, Pentium, anciens portables) et « compatible » (tous les processeurs 64 bits, très lente).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const COMMIT = '96ec4d9823e9d0211944172da35f9f29134af990', src = path.resolve('out/whisper-src'), out = path.resolve('out/voix'), win = process.platform === 'win32', exe = win ? 'whisper-cli.exe' : 'whisper-cli';
const ALL = ['rapide', 'courante', 'compatible'];
/** Sans AVX, le moteur d'origine calcule nombre par nombre. Ce passage en 128 bits le rend environ six fois plus rapide, avec le même résultat. */
const SSE = `#elif defined(__SSSE3__) || defined(GGML_SSE42)
    // Agent MKDD : 128 bits, pour les processeurs sans AVX.
    const __m128i low = _mm_set1_epi8(0x0F), bit = _mm_set1_epi8(0x10), one = _mm_set1_epi16(1);
    const __m128i pick = _mm_set1_epi64x((long long) 0x8040201008040201ULL), spread = _mm_set_epi8(1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0);
    __m128 acc = _mm_setzero_ps();
    float summs = 0.0f;
    for (; ib < nb; ++ib) {
        uint32_t qh; memcpy(&qh, x[ib].qh, sizeof(qh));
        const __m128i q4 = _mm_loadu_si128((const __m128i *) x[ib].qs);
        const __m128i b0 = _mm_shuffle_epi8(_mm_cvtsi32_si128((int) (qh & 0xFFFF)), spread), b1 = _mm_shuffle_epi8(_mm_cvtsi32_si128((int) (qh >> 16)), spread);
        const __m128i x0 = _mm_or_si128(_mm_and_si128(q4, low), _mm_and_si128(_mm_cmpeq_epi8(_mm_and_si128(b0, pick), pick), bit));
        const __m128i x1 = _mm_or_si128(_mm_and_si128(_mm_srli_epi16(q4, 4), low), _mm_and_si128(_mm_cmpeq_epi8(_mm_and_si128(b1, pick), pick), bit));
        const __m128i p0 = _mm_madd_epi16(_mm_maddubs_epi16(x0, _mm_loadu_si128((const __m128i *) y[ib].qs)), one);
        const __m128i p1 = _mm_madd_epi16(_mm_maddubs_epi16(x1, _mm_loadu_si128((const __m128i *) (y[ib].qs + 16))), one);
        summs += GGML_CPU_FP16_TO_FP32(x[ib].m) * GGML_CPU_FP16_TO_FP32(y[ib].s);
        acc = _mm_add_ps(acc, _mm_mul_ps(_mm_cvtepi32_ps(_mm_add_epi32(p0, p1)), _mm_set1_ps(GGML_CPU_FP16_TO_FP32(x[ib].d) * GGML_CPU_FP16_TO_FP32(y[ib].d))));
    }
    acc = _mm_add_ps(acc, _mm_movehl_ps(acc, acc)); acc = _mm_add_ss(acc, _mm_shuffle_ps(acc, acc, 1));
    *s = _mm_cvtss_f32(acc) + summs;
`;
const android = process.argv.includes('--android');
if (!android && ALL.every(n => existsSync(path.join(out, n, exe)))) { console.log('Moteur vocal déjà construit.'); process.exit(0); }
const run = (c, a, env = {}) => execFileSync(c, a, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });
rmSync(src, { recursive: true, force: true }); mkdirSync(src, { recursive: true }); run('git', ['-C', src, 'init', '-q']); run('git', ['-C', src, 'fetch', '-q', '--depth', '1', 'https://github.com/ggml-org/whisper.cpp', COMMIT]); run('git', ['-C', src, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD']);
const head = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD']).toString().trim(); if (head !== COMMIT) throw new Error('Source inattendue : ' + head);
const q = path.join(src, 'ggml/src/ggml-cpu/arch/x86/quants.c'), code = readFileSync(q, 'utf8').replace(/\r\n/g, '\n'), from = code.indexOf('void ggml_vec_dot_q5_1_q8_1('), at = code.indexOf('#else\n    UNUSED(nb);', from);
if (from < 0 || at < 0 || code.slice(from, at).split('\nvoid ').length > 1) throw new Error('Emplacement introuvable dans ' + q); writeFileSync(q, code.slice(0, at) + SSE + code.slice(at));
// Processeur occupé : à l'origine, un fil qui attend les autres tourne à vide et leur prend le cœur (dix fois plus lent, l'écran semblait bloqué). Il cède maintenant sa place.
const c = path.join(src, 'ggml/src/ggml-cpu/ggml-cpu.c'), cpu = readFileSync(c, 'utf8').replace(/\r\n/g, '\n'), spin = 'while (atomic_load_explicit(&tp->n_barrier_passed, memory_order_relaxed) == n_passed) {\n        ggml_thread_cpu_relax();'; if (cpu.split(spin).length !== 2 || !cpu.includes('static int sched_yield (void)')) throw new Error('Emplacement introuvable dans ' + c);
writeFileSync(c, cpu.replace(spin, 'unsigned turns = 0;\n    while (atomic_load_explicit(&tp->n_barrier_passed, memory_order_relaxed) == n_passed) {\n        if (++turns % 1024 == 0) { sched_yield(); } else { ggml_thread_cpu_relax(); }'));
if (android) {
  // Android lance un programme seulement s'il est rangé parmi les bibliothèques : d'où le nom « lib….so ». « rapide » : processeurs ARM récents ; l'autre sert de repli.
  const ndk = process.env.ANDROID_NDK_HOME, libs = path.resolve('android/app/src/main/jniLibs'), V = [['arm64-v8a', 'libwhisper-rapide', ['-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16']], ['arm64-v8a', 'libwhisper', ['-DGGML_CPU_ARM_ARCH=armv8-a']], ['armeabi-v7a', 'libwhisper', []], ['x86_64', 'libwhisper', ['-DGGML_SSE42=ON', ...['AVX', 'AVX2', 'FMA', 'F16C', 'BMI2'].map(x => `-DGGML_${x}=OFF`)]]];
  rmSync(libs, { recursive: true, force: true });
  for (const [abi, name, more] of V) {
    const b = path.join(src, `b-${abi}-${name}`); run('cmake', ['-S', src, '-B', b, `-DCMAKE_TOOLCHAIN_FILE=${ndk}/build/cmake/android.toolchain.cmake`, `-DANDROID_ABI=${abi}`, '-DANDROID_PLATFORM=android-26', '-DANDROID_STL=c++_static', '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_SERVER=OFF', '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', '-DCMAKE_EXE_LINKER_FLAGS=-Wl,-z,max-page-size=16384', ...more]);
    run('cmake', ['--build', b, '--target', 'whisper-cli', '-j', '4']); mkdirSync(path.join(libs, abi), { recursive: true }); copyFileSync(path.join(b, 'bin/whisper-cli'), path.join(libs, abi, `${name}.so`));
  }
  console.log('Moteur vocal Android construit.'); process.exit(0);
}
for (const n of ALL) {
  const on = n === 'rapide' ? 'ON' : 'OFF', sse = n === 'courante', flags = sse && win ? { CFLAGS: '/D__SSE3__ /D__SSSE3__', CXXFLAGS: '/D__SSE3__ /D__SSSE3__' } : {}, b = path.join(src, 'b-' + n);
  // Tout est dans un seul fichier : aucune bibliothèque Microsoft à installer en plus.
  run('cmake', ['-S', src, '-B', b, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_SERVER=OFF', '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', ...['AVX', 'AVX2', 'FMA', 'F16C', 'BMI2'].map(x => `-DGGML_${x}=${on}`), `-DGGML_SSE42=${sse ? 'ON' : on}`, ...(win ? ['-A', 'x64', '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : [])], flags);
  run('cmake', ['--build', b, '--config', 'Release', '--target', 'whisper-cli', '-j', '4']);
  mkdirSync(path.join(out, n), { recursive: true }); copyFileSync([path.join(b, 'bin/Release', exe), path.join(b, 'bin', exe)].find(existsSync), path.join(out, n, exe));
}
copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENCE-whisper.txt')); console.log('Moteur vocal construit.');
