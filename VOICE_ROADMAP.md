# DNMS Voice Agent 2.0 開発レジュメ

Windows優先。既存README/AGENTSの目標を維持する。完了は実装と検証の両方を要する。

- [x] V01 C++20/CMake基盤
- [x] V02 GitHub Actionsビルド
- [ ] V03 Style-Bert-VITS2 API
- [ ] V04 発言読み上げ
- [ ] V05 NPC別設定
- [ ] V06 人格連動
- [ ] V07 WASAPI
- [ ] V08 whisper.cpp
- [ ] V09 Silero VAD
- [ ] V10 RNNoise
- [ ] V11 OpenRouter streaming
- [ ] V12 並列処理
- [ ] V13 割り込み
- [ ] V14 ChatRoom通話
- [ ] V15 仮想音声
- [ ] V16 LINE通話
- [ ] V17 X通話
- [ ] V18 着信・発信
- [ ] V19 記憶/MIP
- [ ] V20 ドリーミング同期
- [ ] V21 ONNX C++
- [ ] V22 INT8
- [ ] V23 モデル取得
- [ ] V24 24人モデル共有
- [ ] V25 グループ通話
- [ ] V26 インストーラー
- [ ] V27 障害復旧
- [ ] V28 性能測定
- [ ] V29 Android
- [ ] V30 Release

目標: 応答1–2秒、停止100ms以内、ソース5MB以下、EXE10MB以下、モデル込み800MB以下、RAM1.5GB以下。未計測。LINE/X実機確認と相手へのAI明示・同意を必須とする。

進捗: V01/V02 初回Voice engine CI成功（a7da364）。V03 ローカルHTTPアダプターと模擬テスト追加済み。実サーバー接続と新CIは未確認。

V03: 模擬TTS CI成功、実サーバー未検証。V04–V06: 手動再生・NPC設定・キーワード話速連動を追加、ChatRoom CI成功、実音声未検証。V07: WASAPIデバイス検出のみ。V08: オプションWhisperモデル読み込みと16kHz mono signed PCM16LEファイルの日本語認識コマンドを追加。Whisper有効ビルド・実認識・連続録音は未検証。V09/V10未着手。

V07: WASAPI指定時間PCM録音追加。V09: 32ms確率フレームの発話境界判定（Silero推論未接続）。V10: オプションRNNoiseアダプター（録音未接続）。V11: SSEパーサー（実通信未接続）。V12: 容量制限付きスレッド間キュー。V13: 世代番号による割り込み・古い応答無効化基盤（実再生未接続）。各新規CI・実機・遅延未確認。

V14–20: 試験通話、指定時間録音、入出力指定、LINE/X手順、状態管理、記憶保存既定ON、最新人格参照を追加。実機通話未検証。V21: ONNX Runtimeオプションとモデル検査。V22: MatMul/Gemmの実験的動的INT8変換ツール。実モデル・音質・速度・ONNX有効ビルド未検証。Python TTSを既定のまま維持。

V23–24: ハッシュ検証付き共有ディスクキャッシュ、初回起動とRAM共有は未接続。V25: 24人発言順管理のみ。V26: Windows基礎ZIP生成。V27–28: キャッシュ復旧テストとTTS HTTP計測ツール。コミット aec893f のChatRoom CI・Voice engine CI・Windows package成功。V29: Android設計と受入条件のみ。V30: 開発プレビュー準備。実機通話、連続STT、ONNX推論、LINE/X自動化、Android実装、正式配布は未完了。30工程の着手は完成を意味しない。

## Phase 2 開発プレビュー（2026-12-15）
P01–P15全工程着手。正式版ではない。ローカルTTS、発話境界付き録音、順次自動応答、試験的割り込み、LINE/X共通手動音声経路、24人順次返答、汎用ONNX推論、INT8比較、承認付きモデル取得、Android HTTPSブラウザ標準音声、耐久試験ツールを追加。自動着信・発信は許可判定のみ。既定Windows ZIPはWhisper/ONNX無効の基礎ビルドで、モデル・DLL・仮想ケーブルは別途必要。実機通話、専用ONNX合成、Android APK、性能・耐久目標は未検証。GitHub ActionsのZIPは開発用成果物であり正式Releaseではない。CI成功と実機受入を区別する。
