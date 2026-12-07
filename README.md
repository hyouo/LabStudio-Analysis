# Lab Studio Analysis

**七个本地分析工作台，原始文件只读。** 在一台电脑上查看实验数据，按孔、样本或区间复核结果。无需账号或激活码，运行时不依赖分析服务器。

A local, read-only viewer for qPCR, cytometry, digital PCR, protein assays, chromatography, infrared spectra and microscopy. Available as a Windows desktop app or a locally served web app.

[Windows 下载](https://github.com/hyouo/LabStudio-Analysis/releases/latest) · [构建与测试](#构建与测试) · [MIT 许可证](LICENSE)

![分析工作台首页](docs/home.png)

## 使用

从左侧选择工作台，再把文件拖入窗口，或点「打开文件」。配套文件请在同一次打开时一起选择。每个标签页保留各自的分析状态，关闭标签页即可释放该会话。退出程序后，文件和分析设置不会自动恢复。

| 工作台 | 接受的输入 | 能做什么 |
| --- | --- | --- |
| qPCR | RDML、含 RDML 的 LC96P、CFX XLSX、带 Well 及 Cq 或 Ct 列的分隔表 | 孔板、扩增曲线、熔解导数峰与结果联动，查看报告 Cq、同名样品均值和样本标准差。支持 96、384 孔及带孔号的自由布局。 |
| 流式细胞术 | 单数据集 FCS 2.0、3.0、3.1 | 读取存储通道，切换密度图和散点图，选择线性或 Asinh 显示，框选矩形门查看计数、比例与均值。 |
| dPCR | 振幅 CSV 与配套报告、QuantaSoft 1.7.4.0917 QLP | 通过孔板、散点和采集编号定位分区，查看振幅、来源分类及报告读数。 |
| BCA | Gen5 96 孔 XLSX、可选的 plateReadeR 布局 CSV | 浏览孔板。562 nm 且布局含空白和标准孔时，按扣空白后的吸光度线性反算浓度、计算样本 SD 和 CV。 |
| 色谱 | 以分钟为单位的时间与信号双列文本、LabSolutions 文本、ChemStation 130 单通道 DAD CH | 多进样叠图，选择基线，测量区间积分，定位采样点。 |
| 红外光谱 | 明文 JCAMP-DX 的 XYPOINTS、X++ 数字序列，或波数与读数双列文本 | 波数倒序显示，切换多谱块，同单位叠图，测量谱带。 |
| 细胞图像 | 8 位 PNG、JPEG，可附同尺寸的 8 位灰度标签 PNG | 按标签统计对象，或对亮目标使用 Otsu 与八邻域连通分析。查看面积、中心坐标与平均显示灰度。 |

**只读范围**　调整门、积分窗口和分割阈值只影响内存中的统计与显示。程序没有观测值编辑、事件删减、模拟数据生成、原格式写回或上传接口。桌面版使用系统 WebView 的文件选择与拖放，不向网页提供任意路径文件读写命令。打开文件不代表已鉴定其来源真实性。

**判读方法**　qPCR 的 Cq 来自来源报告，熔解导数主峰用相邻温度间的负差商估算。流式按文件存储的通道统计，不额外应用补偿矩阵。区间积分先插值到两端，再按横坐标递增方向做有符号梯形积分，可扣除端点连线。图像测量基于 8 位显示灰度，不适用于高位深原始强度定量。

**兼容边界**　不支持 PCRD、XPT、WSP、XIT、项目交接包或教学副本。仪器软件的版本、字段及布局可能不同，建议先用已知结果核对。用于数据浏览与分析复核，不用于临床诊断。

## 构建与测试

网页端需要 Node.js 24 和 npm。在项目根目录运行

```sh
npm ci
npm test
npm run dev
```

浏览器打开终端显示的本机地址。运行 `npm run build` 会生成静态资源到 `dist/`，请通过本地 HTTP 服务访问。首次安装依赖需要网络，分析时不需要上传文件。

Windows x64 桌面端还需 Rust 稳定工具链、Rust 标准库文档、Windows C++ 构建工具和 WebView2。建议使用默认 Rust 安装配置。在完成 `npm ci` 后运行

```sh
npm run tauri -- dev
npm run tauri -- build --bundles nsis
```

默认安装包位于 `src-tauri/target/release/bundle/nsis/`。Windows 构建未签名，系统可能提示未知发布者。构建过程将依赖许可收集到安装目录的 `licenses/`。

## 代码结构

- `src/main.tsx` 负责文件选择、拖放、会话与工作台导航。
- `src/qpcr/`、`src/flow/`、`src/plates/` 负责读取文件和统计。
- `src/signal.ts`、`src/objects.ts` 分别实现信号与图像测量。
- `src-tauri/` 是独立的桌面外壳。Web 版与桌面版共享分析代码。

欢迎提交可复现的问题。请只提供最小化且有权公开的示例，勿提交含身份信息的原始数据。

## 许可证

本仓库的项目代码采用 [MIT](LICENSE) 许可证。第三方依赖与所附许可文本保留各自的许可条件。
