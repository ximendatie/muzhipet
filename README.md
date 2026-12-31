# 牧之桌宠

牧之默认趴睡，胸背随呼吸起伏，偶尔轻轻收一下耳朵。第一次单击时它会起身笑一笑，第二次会趴着抬头看你。每次回应后都会重新闭眼睡觉。悬停不会唤醒，播放期间连点也不会重播。

## 调整回应和睡眠

右键牧之或程序坞图标即可调整，两项偏好都保存在本机。

- **点击回应**默认选「轮流回应」，也可以固定为「起身笑一笑」或「趴着抬头」。新选择从下次单击开始生效。选择轮流回应时，每次启动都从笑脸开始。
- **睡眠微动作**默认开启。关闭后保持静态睡姿，仍可点击播放回应。隐藏窗口会暂停播放，重新显示时恢复趴睡。
- macOS 打开「减少动态效果」后，睡眠和点击都使用静态图片。视频不可用时也会回退到对应的静态睡姿或站姿笑脸。静态笑脸停留 6.5 秒。

## 移动和缩放

- 拖动牧之调整位置，指针跨过屏幕边界时切换屏幕。滚轮或触控板纵向滚动可缩放，尽量保持脚底中心不动。右键或程序坞菜单可调整大小、置顶、隐藏或退出。
- 位置、大小和置顶状态会自动保存；显示器断开或可用区域变化时，牧之会移回可用屏幕。尺寸超过屏幕时会尽量保持居中并贴近底部，可缩小后完整显示。

## 挡住内容时怎么办

右键牧之或右键程序坞里的桌宠图标，按需要选择。

- **让开 10 秒**。牧之立刻淡到 18% 不透明度，点击和滚动都交给下方窗口。到时自动恢复，也可从程序坞选择「立即恢复互动」。
- **鼠标穿透**。开启后不能直接点击、拖动或滚轮缩放牧之。鼠标移到牧之身上时它才变淡，移开就恢复原样。此选项默认关闭，重启后保留。**右键程序坞图标，再次点「鼠标穿透」即可关闭。**
- **摆放位置**。可将牧之送到当前屏幕的左下角或右下角。连接多台显示器时，也可以指定屏幕，牧之会出现在该屏幕的右下角。隐藏后也能从程序坞这样找回它。

两种穿透方式都保留原来的置顶设置。参见[同类项目对照和回归检查](plans/README.md)。

## 运行和打包

推荐 Node.js 22，已提供 `.nvmrc`。使用 nvm 时先运行 `nvm install`。若用 Node.js 26 安装后缺少 `node_modules/electron/path.txt`，切到 22 后重新运行 `npm ci`。

```bash
npm ci
npm test
npm start
```

运行 `npm run dist` 生成支持 Intel 和 Apple Silicon 的 macOS 通用版，输出到 `dist/`。发布前同步更新 `package.json` 和 `package-lock.json` 的版本，功能升级使用次版本号，修复使用补丁版本号。

打包后在 macOS 上运行 `node_modules/.bin/electron scripts/test-packaged.js`，会使用临时配置打开桌宠并检查打包资源、程序坞菜单和自动恢复。此检查直接加载包内的 `app.asar`，不安装应用。

## 重建睡眠和抬头动画

在项目根目录运行 `node scripts/build-rest.js`。需要支持 libvpx-vp9 的 FFmpeg。脚本读取已有的 `assets/states/wake.webm` 和 `sleep.png`，生成无声透明视频 `breathe.webm` 和 `look.webm`，不会改动原片和笑脸视频。重建后执行 `npm test`，再用 `npm start` 观察两种回应。

## 用 Gemini 替换起身笑脸动画

1. 登录 [Gemini](https://gemini.google.com/)，在左侧边栏选择「制作视频」。个人账号需订阅 Google AI 方案，单位账号需符合条件的 Workspace 许可，使用者须年满 18 岁。参见 [Google 官方帮助](https://support.google.com/gemini/answer/16126339?hl=zh-Hans)。
2. 依次添加[第一张绿幕睡姿图](assets/states/smile-start.png)和[第二张站姿笑脸参考图](assets/states/stand-smile.png)。使用正方形构图，给耳尖和尾巴留空间。粘贴下面的提示词。
3. 生成后先检查四爪、鼻头、毛色和首尾姿势。使用视频下方的分享菜单下载视频。若尾巴出画或结尾没有闭眼，可在同一对话中要求修正。

> 生成一段约 6 秒的写实宠物视频，固定机位、连续镜头。图一是第一帧，也是结束姿势。图二仅用于参考同一只陨石色边牧站立时的脸、体态和笑容。全程只有这一只狗。前 2 秒，牧之从趴睡中睁眼抬头，前爪撑起胸口，后腿伸直，原地站起来。第 2 到 4 秒，四只爪子踩地，臀部与肩部齐高，身体侧向，转头直视镜头，耳朵竖起，眼睛微眯，张嘴露出一点粉舌，开心地对主人笑。最后 2 秒，闭嘴，屈腿趴下，下巴枕回前爪，闭眼，回到图一。保持粉黑斑鼻、白鼻梁和灰黑毛纹一致。全身和耳尖、尾尖始终入画，尾巴贴近身体。保持图一的纯亮绿色背景和固定光线，无地平线、道具、阴影、字幕、运镜或声音。不要走动、跳跃或停在坐姿。

## 抠绿和导入

需要 Python 3、NumPy、OpenCV 和支持 libvpx-vp9 的 FFmpeg。把下载的视频保存为 `~/Downloads/muzhi.mp4`，在项目根目录运行以下命令。

```bash
python3 scripts/build-smile.py ~/Downloads/muzhi.mp4
npm test
npm start
```

脚本会去掉音轨、按第一帧睡姿对齐脚底、逐帧抠绿，用睡姿原图统一首尾的大小和位置。普通导入会在结尾增加 9 帧衔接，再保持约 0.42 秒睡姿。脚本在编码成功后替换 `assets/states/smile.webm`。可传入第二个参数指定其他输出路径。建议先确认首帧是完整睡姿，主体与背景分离，最后一帧也能接回原睡姿。满意后执行 `npm run dist` 更新打包版本。

## 本版素材

即梦 Seedance 1.0 Fast 以 [smile-start.png](assets/states/smile-start.png) 为首帧生成 [smile-chroma.mp4](assets/states/smile-chroma.mp4)。从这条原片重建时使用以下命令。`--jimeng` 仅适用于这条 121 帧原片。脚本柔化尾尖截边，保留站立、摇尾和下趴动作，在低头过程中分区接回开头的睡姿，保持原有时长。

```bash
python3 scripts/build-smile.py --jimeng assets/states/smile-chroma.mp4
```

<details>
<summary>即梦原片提示词</summary>

一个固定机位的真实宠物全身镜头，只有同一只陨石色边境牧羊犬。0–1.6秒：熟睡的狗狗听见主人，迅速睁眼抬头，前爪撑起胸口，后腿蹬地伸直，原地完全站起来，四只爪子着地，臀部抬高与肩齐平。1.6–3.6秒：保持四腿直立站姿，身体侧对镜头，头转向镜头直视主人，耳朵竖起，开心地微眯眼，咧嘴吐出小粉舌，露出灿烂温柔的狗狗笑容。3.6–5秒：原地趴回前爪上，慢慢闭眼，恢复首帧睡姿。保持灰黑白长毛花纹、白鼻梁、粉黑斑鼻不变。始终原地，禁止坐姿、走路和跳跃。全身四脚耳尖尾巴一直在画面内，大小不变。纯亮绿色绿幕固定不变，无地面线，无阴影，无其他物品，无文字。全程无运镜无切镜无变焦，静音。

</details>

<details>
<summary>内置 imagegen 站姿笑脸图提示词</summary>

参考图为 `assets/pet.png` 和 `assets/idle-v3/frames/idle-00.png`，输出为 `assets/states/stand-smile.png`。

Create a production-ready transparent desktop pet sprite, a single photorealistic full-length cutout of this very same adult lean blue merle Border Collie, Muzhi. Use reference 1 for his exact face, ears, eyes, black and pink mottled butterfly nose, white blaze and smile. Reference 2 clarifies his markings. Change his pose to STANDING high on all four legs, not sitting. Body in 3/4 view with his head toward the left of frame and his rump and lowered fluffy white-tipped tail extending toward the right. Face turned directly to camera, happy squinting dark eyes with catchlights and relaxed joyful open mouth showing a little pink tongue, looking lovingly at his owner. Clearly separate all four paws supporting his weight on a level floor, forelegs extended vertically, rump raised level with shoulders, show his long silver-grey back with irregular charcoal spots, soft white chest and legs. Clean natural diffuse light, fine wisps of fur, no accessories, no outlines, no floor or shadow. Full ears, paws, tail in frame with small clear margins, no objects, no text. Real alpha transparency.

</details>
