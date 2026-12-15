#include <iostream>
#ifdef DNMS_WITH_ONNX
#include <onnxruntime_cxx_api.h>
#include <filesystem>
#include <vector>
#include <fstream>
#include <cmath>
#include <cstdint>
#include <algorithm>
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
            auto info=session.GetInputTypeInfo(i).GetTensorTypeAndShapeInfo();
            std::cout<<"input: "<<name.get()<<" dtype="<<info.GetElementType()<<" shape=";
            for(auto dim:info.GetShape())std::cout<<dim<<",";
            std::cout<<"\n";
        }
        for(size_t i=0;i<session.GetOutputCount();++i){
            auto name=session.GetOutputNameAllocated(i,allocator);
            auto info=session.GetOutputTypeInfo(i).GetTensorTypeAndShapeInfo();
            std::cout<<"output: "<<name.get()<<" dtype="<<info.GetElementType()<<" shape=";
            for(auto dim:info.GetShape())std::cout<<dim<<",";
            std::cout<<"\n";
        }
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
int run_onnx_audio(const char* model,const char* input,const char* output){
    try{
        Ort::Env env(ORT_LOGGING_LEVEL_WARNING,"dnms_voice");
        Ort::SessionOptions options;options.SetIntraOpNumThreads(2);
        Ort::Session session(env,std::filesystem::path(model).c_str(),options);
        if(session.GetInputCount()!=1||session.GetOutputCount()!=1)return 1;
        auto info=session.GetInputTypeInfo(0).GetTensorTypeAndShapeInfo();
        auto shape=info.GetShape();
        if(info.GetElementType()!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT||shape.size()!=2||shape[0]!=1)return 1;
        std::ifstream in(input,std::ios::binary|std::ios::ate);
        if(!in)return 1;
        auto bytes=static_cast<std::streamoff>(in.tellg());
        if(bytes<=0||bytes%4||bytes>16*1024*1024)return 1;
        std::vector<float> values(static_cast<size_t>(bytes/4));in.seekg(0);
        if(!in.read(reinterpret_cast<char*>(values.data()),bytes))return 1;
        for(float v:values)if(!std::isfinite(v))return 1;
        if(shape[1]!=-1&&shape[1]!=static_cast<int64_t>(values.size()))return 1;
        shape[1]=static_cast<int64_t>(values.size());
        auto memory=Ort::MemoryInfo::CreateCpu(OrtArenaAllocator,OrtMemTypeDefault);
        auto tensor=Ort::Value::CreateTensor<float>(memory,values.data(),values.size(),shape.data(),shape.size());
        Ort::AllocatorWithDefaultOptions allocator;
        auto inputName=session.GetInputNameAllocated(0,allocator),outputName=session.GetOutputNameAllocated(0,allocator);
        const char* names[]={inputName.get()},*outputs[]={outputName.get()};
        auto result=session.Run(Ort::RunOptions{nullptr},names,&tensor,1,outputs,1);
        if(!result[0].IsTensor())return 1;
        auto outInfo=result[0].GetTensorTypeAndShapeInfo();
        if(outInfo.GetElementType()!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT)return 1;
        auto count=outInfo.GetElementCount();if(!count||count>48000*120)return 1;
        auto data=result[0].GetTensorData<float>();
        std::vector<int16_t> pcm;pcm.reserve(count);
        for(size_t i=0;i<count;++i){if(!std::isfinite(data[i]))return 1;pcm.push_back(static_cast<int16_t>(std::clamp(data[i],-1.f,1.f)*32767));}
        std::ofstream out(output,std::ios::binary|std::ios::trunc);
        return out.write(reinterpret_cast<const char*>(pcm.data()),static_cast<std::streamsize>(pcm.size()*2))?0:1;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
#else
int run_onnx_audio(const char*,const char*,const char*){return 1;}
int probe_onnx(const char*){std::cerr<<"ONNX Runtime disabled\n";return 1;}
#endif
