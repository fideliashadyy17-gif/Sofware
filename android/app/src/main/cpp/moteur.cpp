// Lance le moteur Node (nodejs-mobile) dans l'application et envoie sa sortie au journal d'Android.
#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include "node.h"

static int fds[2];
static void *drain(void *) {
    char b[2048]; ssize_t n;
    while ((n = read(fds[0], b, sizeof b - 1)) > 0) { if (b[n - 1] == '\n') n--; b[n] = 0; __android_log_write(ANDROID_LOG_INFO, "AgentMKDD", b); }
    return nullptr;
}
static std::string text(JNIEnv *e, jstring s) { const char *c = e->GetStringUTFChars(s, nullptr); std::string r(c); e->ReleaseStringUTFChars(s, c); return r; }

extern "C" JNIEXPORT jint JNICALL Java_studio_agent_mobile_Engine_node(JNIEnv *e, jclass, jobjectArray args, jstring home, jstring tmp) {
    setenv("HOME", text(e, home).c_str(), 1); setenv("TMPDIR", text(e, tmp).c_str(), 1);
    if (pipe(fds) == 0) { dup2(fds[1], STDOUT_FILENO); dup2(fds[1], STDERR_FILENO); setvbuf(stdout, nullptr, _IONBF, 0); pthread_t t; if (pthread_create(&t, nullptr, drain, nullptr) == 0) pthread_detach(t); }
    // libuv exige que tous les arguments se suivent en mémoire.
    std::vector<std::string> l; size_t size = 0; jsize n = e->GetArrayLength(args);
    for (jsize i = 0; i < n; i++) { l.push_back(text(e, (jstring) e->GetObjectArrayElement(args, i))); size += l.back().size() + 1; }
    char *all = (char *) calloc(size, 1), *p = all; std::vector<char *> argv;
    for (auto &s : l) { memcpy(p, s.c_str(), s.size()); argv.push_back(p); p += s.size() + 1; }
    argv.push_back(nullptr);
    return node::Start(n, argv.data());
}
