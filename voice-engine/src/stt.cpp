#include <iostream>
#ifdef DNMS_WITH_WHISPER
#include <whisper.h>
#endif
int probe_stt(const char* model){
#ifdef DNMS_WITH_WHISPER
    auto params=whisper_context_default_params();
    auto* ctx=whisper_init_from_file_with_params(model,params);
    if(!ctx){std::cerr<<"Model load failed\n";return 1;}
    whisper_free(ctx);
    std::cout<<"Whisper model loaded\n";return 0;
#else
    (void)model;
    std::cerr<<"Build with DNMS_WITH_WHISPER=ON\n";return 1;
#endif
}
