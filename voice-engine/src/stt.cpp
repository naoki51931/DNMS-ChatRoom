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

#include <fstream>
#include <vector>
#include <cstdint>
#include <memory>
#include <string>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#include <sstream>
#ifdef DNMS_WITH_WHISPER
static int transcribe_loaded(whisper_context* ctx,const char* input,std::ostream& out){
    std::ifstream in(input,std::ios::binary|std::ios::ate);
    if(!in)return 1;
    const auto size=static_cast<std::streamoff>(in.tellg());
    if(size<=0 || size%2 || size>16000*2*120)return 1;
    in.seekg(0);
    std::vector<unsigned char> bytes(static_cast<size_t>(size));
    if(!in.read(reinterpret_cast<char*>(bytes.data()),size))return 1;
    std::vector<float> samples(bytes.size()/2);
    for(size_t i=0;i<samples.size();++i){
        int v=bytes[2*i]+256*bytes[2*i+1];
        samples[i]=(v>=32768?v-65536:v)/32768.0f;
    }
    auto params=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.language="ja"; params.print_progress=false; params.print_realtime=false;
    params.print_timestamps=false; params.translate=false;
    if(whisper_full(ctx,params,samples.data(),static_cast<int>(samples.size()))!=0)return 1;
    for(int i=0;i<whisper_full_n_segments(ctx);++i)
        out<<whisper_full_get_segment_text(ctx,i);
    out<<"\n";return 0;
}
#endif
int transcribe_pcm(const char* model,const char* input){
#ifdef DNMS_WITH_WHISPER
    std::unique_ptr<whisper_context,decltype(&whisper_free)> ctx(whisper_init_from_file_with_params(model,whisper_context_default_params()),whisper_free);
    return ctx?transcribe_loaded(ctx.get(),input,std::cout):1;
#else
    (void)model;(void)input;
    std::cerr<<"Build with DNMS_WITH_WHISPER=ON\n";return 1;
#endif
}

int stt_worker(const char* model){
#ifdef DNMS_WITH_WHISPER
    std::unique_ptr<whisper_context,decltype(&whisper_free)> ctx(whisper_init_from_file_with_params(model,whisper_context_default_params()),whisper_free);
    if(!ctx)return 1;
    #ifdef _WIN32
    _setmode(_fileno(stdout),_O_BINARY);
    #endif
    std::cout<<"READY"<<std::endl;
    std::string path;
    while(std::getline(std::cin,path)){
        if(path=="QUIT")break;
        if(path.empty()||path.size()>4096){std::cout<<"ERROR"<<std::endl;continue;}
        std::ostringstream transcript;
        auto rc=transcribe_loaded(ctx.get(),path.c_str(),transcript);
        auto value=transcript.str();
        if(rc||value.size()>65536){std::cout<<"ERROR"<<std::endl;continue;}
        std::cout<<"OK "<<value.size()<<"\n"<<value<<std::flush;
    }
    return 0;
#else
    (void)model;return 1;
#endif
}
