# DNMS-ChatRoom
独立したブラウザ版NPCチャット。DNMS本体の固定コミットから会話ポリシーを取得する。初期24人、最大256人。ローカル保存のみ。MinecraftやWorldの実体・記憶との同期、LLMは未実装。ローカルMIPを実装。

Node.js 22: `npm install` → `npm run dev`。`npm test` と `npm run build` で検証。Pages公開は Settings → Pages → GitHub Actions を選択。


## 会話記憶・MIP・5日間保持（2026-12-04）
- DNMS本体の `portable/memory-policy.ts` を共通実装元とする。WorldとChatRoomは固定コミットとGit blobハッシュを検証して取得する。
- 個別会話を記録し、MIPで指示・約束・知識・一般会話に分類して共有索引を生成する。原文の短縮であり、LLMによる意味的要約ではない。個別指示の所有者を保持し、他NPCへの命令と混同しないこと。
- 通常の記憶検索は実時間の直近5日（120時間）に限定する。期限超過分は原文と共有索引情報をZIP（Deflate、memory.json）に格納し、ブラウザIndexedDBの dnms-memory-archives に保存する。World/ChatRoomの名前空間を分離する。
- 起動時、MIP実行時および60秒間隔で期限を確認する。ZIP保存成功後にのみ対象原文・索引を現役記憶から除外する。失敗時は原文を保持する。ブラウザ終了中は処理しない。
- MIPはWorldでは24000シミュレーションtickごと、ChatRoomではローカル日付変更時に実行する。手動実行と直近20件のログ表示あり。ブラウザ版のMIPログは最大365件を保存する。
- 未完了: Minecraft/Java側の5日保持・ZIP適用、既存チャット表示履歴への期限適用、旧履歴移行、ZIP一覧・取得・復元UI、アプリ間の記憶同期、意味的要約、記憶による自律意思決定、長期容量管理、CI・実機検証。現状はブラウザごとのローカル記憶であり、3アプリの実データ共有ではない。
