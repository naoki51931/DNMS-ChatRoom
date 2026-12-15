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
