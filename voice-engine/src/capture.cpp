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
int record_pcm(const char* path,int seconds){
    if(seconds<1||seconds>120)return 1;
    if(FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED)))return 1;
    struct ComGuard{~ComGuard(){CoUninitialize();}} guard;
    ComPtr<IMMDeviceEnumerator> enumerator;
    ComPtr<IMMDevice> device;
    ComPtr<IAudioClient> client;
    ComPtr<IAudioCaptureClient> capture;
    if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_ALL,IID_PPV_ARGS(enumerator.GetAddressOf())))||
       FAILED(enumerator->GetDefaultAudioEndpoint(eCapture,eConsole,device.GetAddressOf()))||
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
    while(pcm.size()<target&&std::chrono::steady_clock::now()<deadline){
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
    }
    if(pcm.size()!=target)return 1;
    std::ofstream out(path,std::ios::binary|std::ios::trunc);
    return out.write(reinterpret_cast<const char*>(pcm.data()),static_cast<std::streamsize>(pcm.size()))?0:1;
}
#else
int record_pcm(const char*,int){return 1;}
#endif
