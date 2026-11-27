# AI 选区重绘 · CEP 版（PS 2025 用这个）

上一版做的是 UXP 插件，但 PS 2025 对「未签名、放在 External 目录」的 UXP 插件加载很严，
放进去以后 PS 根本没扫描它（插件存储里没有它的记录）。所以换成了 CEP 扩展 —— PS 2025 里
仍然带着 CEP 引擎（`Required\CEP\CEPHtmlEngine`），跑的是标准浏览器内核，界面和交互都能做得更像豆包。

## 已做好的事

1. 扩展装到了：`C:\Users\xzf\AppData\Roaming\Adobe\CEP\extensions\com.smx.ai.retouch.cep`
2. 已经写好注册表 `PlayerDebugMode = 1`（CSXS.11 和 CSXS.12 都写了），
   这是让 PS 加载「未签名」扩展的开关，不写的话 PS 会直接忽略这个扩展。

## 怎么打开

**重启 Photoshop**，然后两个位置任选：

- 菜单栏「增效工具」→「扩展」→「AI 选区重绘」
- 或「窗口」→「扩展」→「AI 选区重绘」

第一次点击会有一点延迟（CEF 内核要初始化），面板出来前空白一两秒是正常的。

## 怎么用

1. 用选框工具圈出要改的区域
2. 点「读取选区」，选区截图出现在聊天里
3. 打字说怎么改，等 10–30 秒出图
4. 点「应用到选区」，自动新建图层、拉伸到选区原始尺寸贴回原位

## 目录结构

```
com.smx.ai.retouch.cep\
├── CSXS\manifest.xml        # 扩展声明，决定菜单名和面板尺寸
├── com.smx.ai.retouch.cep.debug  # 让 CEP 认为已签名（文件名必须是 bundleId）
├── CSInterface.js           # 精简版 Adobe 桥接
├── host.jsx                 # ExtendScript：导出选区 / 贴回选区
├── index.html
├── style.css
└── main.js                  # 界面逻辑 + 接口调用
```

改完代码后，把这个目录整个复制回 `%APPDATA%\Adobe\CEP\extensions\com.smx.ai.retouch.cep`，
然后在 PS 里关掉面板再重新打开（CEP 不用重启 PS，比 UXP 方便）。

## 调试

如果面板打开是空白，或者点按钮报 `EvalScript error.`，在 PS 里执行「文件 → 脚本 → 浏览」
选择 `host.jsx` 可以单独验证脚本本身有没有问题。
