#include <iostream>
#ifdef DNMS_WITH_ONNX
#include <onnxruntime_cxx_api.h>
#include <filesystem>
int probe_onnx(const char* path){
    try{
        Ort::Env env(ORT_LOGGING_LEVEL_WARNING,"dnms_voice");
        Ort::SessionOptions options;
        options.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_ALL);
        options.SetIntraOpNumThreads(2);
        Ort::Session session(env,std::filesystem::path(path).c_str(),options);
        Ort::AllocatorWithDefaultOptions allocator;
        for(size_t i=0;i<session.GetInputCount();++i){
            auto name=session.GetInputNameAllocated(i,allocator);
            std::cout<<"input: "<<name.get()<<"\n";
        }
        for(size_t i=0;i<session.GetOutputCount();++i){
            auto name=session.GetOutputNameAllocated(i,allocator);
            std::cout<<"output: "<<name.get()<<"\n";
        }
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
#else
int probe_onnx(const char*){std::cerr<<"ONNX Runtime disabled\n";return 1;}
#endif
