#include <iostream>
#ifdef DNMS_WITH_ONNX
#include <onnxruntime_cxx_api.h>
#include <filesystem>
#include <vector>
#include <fstream>
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <string>
#include <stdexcept>
#include <utility>
#include <cstdio>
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

int run_onnx_fixture(const char* model,const char* input,const char* output){
 try{
  std::ifstream in(input,std::ios::binary);char magic[8];if(!in.read(magic,8)||std::string(magic,8)!="DNMSIN01")return 1;
  auto read=[&](auto& v){if(!in.read(reinterpret_cast<char*>(&v),sizeof(v)))throw std::runtime_error("truncated fixture");};
  uint32_t n;read(n);if(!n||n>32)return 1;
  Ort::Env env(ORT_LOGGING_LEVEL_WARNING,"dnms_voice");Ort::SessionOptions opts;opts.SetIntraOpNumThreads(2);
  Ort::Session session(env,std::filesystem::path(model).c_str(),opts);
  if(session.GetInputCount()!=n||session.GetOutputCount()!=1)return 1;
  Ort::AllocatorWithDefaultOptions alloc;auto mem=Ort::MemoryInfo::CreateCpu(OrtArenaAllocator,OrtMemTypeDefault);
  std::vector<std::string> names;names.reserve(n);std::vector<Ort::Value> tensors;size_t total=0;
  for(uint32_t i=0;i<n;++i){
   uint32_t len,type,rank;read(len);if(!len||len>256)return 1;
   std::string name(len,' ');if(!in.read(name.data(),len)||name.find(char(0))!=std::string::npos||std::find(names.begin(),names.end(),name)!=names.end())return 1;
   read(type);read(rank);if(rank>8||(type!=1&&type!=7))return 1;
   std::vector<int64_t> shape(rank);size_t count=1;
   for(auto& dim:shape){uint64_t d;read(d);if(!d||d>16777216||count>16777216/d)return 1;dim=static_cast<int64_t>(d);count*=static_cast<size_t>(d);}
   size_t bytes=count*(type==1?4:8);if(bytes>64*1024*1024-total)return 1;total+=bytes;
   size_t index=0;for(;index<n;++index){auto key=session.GetInputNameAllocated(index,alloc);if(name==key.get())break;}if(index==n)return 1;
   auto info=session.GetInputTypeInfo(index).GetTensorTypeAndShapeInfo();auto expected=info.GetShape();
   if(info.GetElementType()!=static_cast<ONNXTensorElementDataType>(type)||expected.size()!=rank)return 1;
   for(size_t j=0;j<rank;++j)if(expected[j]>=0&&expected[j]!=shape[j])return 1;
   auto tensor=Ort::Value::CreateTensor(alloc,shape.data(),rank,static_cast<ONNXTensorElementDataType>(type));
   if(type==1){auto data=tensor.GetTensorMutableData<float>();if(!in.read(reinterpret_cast<char*>(data),bytes))return 1;for(size_t j=0;j<count;++j)if(!std::isfinite(data[j]))return 1;}
   else if(!in.read(reinterpret_cast<char*>(tensor.GetTensorMutableData<int64_t>()),bytes))return 1;
   names.push_back(std::move(name));tensors.push_back(std::move(tensor));
  }
  if(in.peek()!=EOF)return 1;
  std::vector<const char*> keys;for(auto& name:names)keys.push_back(name.c_str());
  auto outputName=session.GetOutputNameAllocated(0,alloc);const char* outputs[]={outputName.get()};
  auto result=session.Run(Ort::RunOptions{nullptr},keys.data(),tensors.data(),n,outputs,1);
  if(!result[0].IsTensor())return 1;auto info=result[0].GetTensorTypeAndShapeInfo();auto count=info.GetElementCount();
  if(info.GetElementType()!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT||!count||count>5760000)return 1;
  auto data=result[0].GetTensorData<float>();std::vector<int16_t> pcm;pcm.reserve(count);
  for(size_t i=0;i<count;++i){if(!std::isfinite(data[i]))return 1;pcm.push_back(static_cast<int16_t>(std::clamp(data[i],-1.f,1.f)*32767));}
  std::ofstream out(output,std::ios::binary|std::ios::trunc);return out.write(reinterpret_cast<const char*>(pcm.data()),static_cast<std::streamsize>(count*2))?0:1;
 }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
#else
int run_onnx_fixture(const char*,const char*,const char*){return 1;}
int run_onnx_audio(const char*,const char*,const char*){return 1;}
int probe_onnx(const char*){std::cerr<<"ONNX Runtime disabled\n";return 1;}
#endif
