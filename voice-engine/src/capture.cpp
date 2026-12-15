#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifdef _WIN32
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <wrl/client.h>
#include <iostream>
using Microsoft::WRL::ComPtr;
int probe_capture() {
    HRESULT hr=CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if(FAILED(hr)) return 1;
    int result=1;
    {
        ComPtr<IMMDeviceEnumerator> enumerator;
        ComPtr<IMMDevice> device;
        ComPtr<IAudioClient> client;
        if(SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(enumerator.GetAddressOf()))) &&
           SUCCEEDED(enumerator->GetDefaultAudioEndpoint(eCapture,eConsole,device.GetAddressOf())) &&
           SUCCEEDED(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(client.GetAddressOf())))) {
            WAVEFORMATEX* format=nullptr;
            if(SUCCEEDED(client->GetMixFormat(&format)) && format) {
                std::cout << "Capture: " << format->nSamplesPerSec << " Hz, " << format->nChannels << " channels\n";
                CoTaskMemFree(format); result=0;
            }
        }
    }
    CoUninitialize();
    return result;
}
#else
#include <iostream>
int probe_capture(){std::cerr<<"WASAPI requires Windows\n";return 1;}
#endif

#ifdef _WIN32
#include <chrono>
#include <thread>
#include <vector>
#include <fstream>
#include <algorithm>
#include <cstdint>
#include <cmath>
#include "vad.hpp"
int record_pcm(const char* path,int seconds,const wchar_t* endpoint,bool detect){
    if(seconds<1||seconds>120)return 1;
    if(FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED)))return 1;
    struct ComGuard{~ComGuard(){CoUninitialize();}} guard;
    ComPtr<IMMDeviceEnumerator> enumerator;
    ComPtr<IMMDevice> device;
    ComPtr<IAudioClient> client;
    ComPtr<IAudioCaptureClient> capture;
    if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(enumerator.GetAddressOf())))||
       FAILED(endpoint&&*endpoint?enumerator->GetDevice(endpoint,device.GetAddressOf()):enumerator->GetDefaultAudioEndpoint(eCapture,eConsole,device.GetAddressOf()))||
       FAILED(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(client.GetAddressOf()))))return 1;
    WAVEFORMATEX format{};
    format.wFormatTag=WAVE_FORMAT_PCM;format.nChannels=1;format.nSamplesPerSec=16000;
    format.wBitsPerSample=16;format.nBlockAlign=2;format.nAvgBytesPerSec=32000;
    if(FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM|AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,1000000,0,&format,nullptr))||
       FAILED(client->GetService(IID_PPV_ARGS(capture.GetAddressOf()))))return 1;
    const size_t target=static_cast<size_t>(seconds)*32000;
    std::vector<unsigned char> pcm;pcm.reserve(target);
    if(FAILED(client->Start()))return 1;
    struct StopGuard{IAudioClient* client;~StopGuard(){client->Stop();}} stop{client.Get()};
    const auto deadline=std::chrono::steady_clock::now()+std::chrono::seconds(seconds+5);
    SpeechEndpoint vad;size_t analyzed=0;bool ended=false,started=false;
    while(!ended&&pcm.size()<target&&std::chrono::steady_clock::now()<deadline){
        UINT32 packet=0;
        if(FAILED(capture->GetNextPacketSize(&packet)))return 1;
        if(!packet){std::this_thread::sleep_for(std::chrono::milliseconds(5));continue;}
        BYTE* data=nullptr;UINT32 frames=0;DWORD flags=0;
        if(FAILED(capture->GetBuffer(&data,&frames,&flags,nullptr,nullptr)))return 1;
        const auto count=std::min(target-pcm.size(),static_cast<size_t>(frames)*2);
        if(flags&AUDCLNT_BUFFERFLAGS_SILENT)pcm.insert(pcm.end(),count,0);
        else if(data)pcm.insert(pcm.end(),data,data+count);
        else {capture->ReleaseBuffer(frames);return 1;}
        if(FAILED(capture->ReleaseBuffer(frames)))return 1;
        if(detect)while(analyzed+1024<=pcm.size()){
            double sum=0;for(size_t j=analyzed;j<analyzed+1024;j+=2){int v=pcm[j]|(int(pcm[j+1])<<8);if(v>=32768)v-=65536;sum+=double(v)*v;}
            analyzed+=1024;auto event=vad.update(std::sqrt(sum/512)>500?0.8f:0.1f);
            if(event==SpeechEvent::start)started=true;
            if(event==SpeechEvent::end){ended=true;pcm.resize(analyzed);break;}
        }
    }
    if(!ended&&pcm.size()!=target)return 1;
    if(detect&&!started)pcm.clear();
    std::ofstream out(path,std::ios::binary|std::ios::trunc);
    return out.write(reinterpret_cast<const char*>(pcm.data()),static_cast<std::streamsize>(pcm.size()))?0:1;
}
#else
int record_pcm(const char*,int,const wchar_t*,bool){return 1;}
#endif

#ifdef _WIN32
#include <functiondiscoverykeys_devpkey.h>
#include <propvarutil.h>
int list_audio_devices(){
    if(FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED)))return 1;
    struct Guard{~Guard(){CoUninitialize();}} guard;
    ComPtr<IMMDeviceEnumerator> enumerator;
    if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(enumerator.GetAddressOf()))))return 1;
    for(auto flow:{eCapture,eRender}){
        ComPtr<IMMDeviceCollection> devices;
        if(FAILED(enumerator->EnumAudioEndpoints(flow,DEVICE_STATE_ACTIVE,devices.GetAddressOf())))return 1;
        UINT count=0;if(FAILED(devices->GetCount(&count)))return 1;
        for(UINT i=0;i<count;++i){
            ComPtr<IMMDevice> device;LPWSTR id=nullptr;
            if(FAILED(devices->Item(i,device.GetAddressOf()))||FAILED(device->GetId(&id)))continue;
            ComPtr<IPropertyStore> props;PROPVARIANT value;PropVariantInit(&value);
            if(SUCCEEDED(device->OpenPropertyStore(STGM_READ,props.GetAddressOf())))props->GetValue(PKEY_Device_FriendlyName,&value);
            std::wcout<<(flow==eCapture?L"capture":L"render")<<L"\t"<<id<<L"\t"<<(value.vt==VT_LPWSTR?value.pwszVal:L"")<<L"\n";
            PropVariantClear(&value);CoTaskMemFree(id);
        }
    }
    return 0;
}
#else
int list_audio_devices(){return 1;}
#endif

#ifdef _WIN32
int check_capture_endpoint(const wchar_t* endpoint){
 if(!endpoint||!*endpoint||FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED)))return 1;
 struct Guard{~Guard(){CoUninitialize();}} guard;
 ComPtr<IMMDeviceEnumerator> enumerator;ComPtr<IMMDevice> device;ComPtr<IMMEndpoint> info;ComPtr<IAudioClient> client;DWORD state=0;EDataFlow flow;
 if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(enumerator.GetAddressOf())))||
 FAILED(enumerator->GetDevice(endpoint,device.GetAddressOf()))||FAILED(device->GetState(&state))||state!=DEVICE_STATE_ACTIVE||
 FAILED(device.As(&info))||FAILED(info->GetDataFlow(&flow))||flow!=eCapture||
 FAILED(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(client.GetAddressOf()))))return 1;
 WAVEFORMATEX format{};format.wFormatTag=WAVE_FORMAT_PCM;format.nChannels=1;format.nSamplesPerSec=16000;format.wBitsPerSample=16;format.nBlockAlign=2;format.nAvgBytesPerSec=32000;
 return FAILED(client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM|AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,1000000,0,&format,nullptr))?1:0;
}
#else
int check_capture_endpoint(const wchar_t*){return 1;}
#endif
