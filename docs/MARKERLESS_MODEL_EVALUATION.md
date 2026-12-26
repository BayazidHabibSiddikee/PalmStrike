# Markerless weapon detection evaluation

## Decision

Do not bundle a generic pretrained detector as the weapon recognizer. The repository has no labelled sword images, and the available default model does not include a sword class. Keep the printed identity marker as the production weapon selector. A custom markerless detector remains a candidate after a representative, rights-cleared dataset exists.

## Candidate comparison

| Candidate | Browser/platform fit | Size and latency evidence | Target-class fit | Decision |
| --- | --- | --- | --- | --- |
| MediaPipe Object Detector with EfficientDet-Lite0 | Supported by the already bundled `@mediapipe/tasks-vision` Web API. Google documents a 320×320 input and int8, float16 and float32 variants. | Google Model Maker reports 4.4 MB int8 and 37 ms CPU latency on Pixel 4 with four threads. This is a mobile reference, not a PalmStrike browser benchmark. | COCO has 80 labels. The label map contains baseball bat and knife, but no sword. | Best future deployment path for a custom TFLite detector, not suitable as-is for sword identity. |
| MediaPipe Object Detector with RF-DETR Nano | Google currently says this model is not supported by its Web Object Detector because the web path uses TFLite/WebGL2 and lacks required transformer operations. | Google reports 47.0–47.7 COCO AP at 384×384, but this is not browser latency or a sword result. | COCO pretrained classes do not include sword. | Do not integrate into the browser client now. Re-evaluate if WebGPU/LiteRT support becomes available and a custom model is trained. |
| ONNX Runtime Web with WebGPU | Runs ONNX inference in current Chrome/Edge platforms with WebGPU. WASM is an option for lightweight models. Browser/device support varies, so a runtime fallback and device testing are required. | Runtime documentation describes execution-provider trade-offs but gives no PalmStrike-specific model size or latency. | Requires a separate suitable model and labelled sword data. | No model or dataset is available to justify adding the dependency. |
| Ultralytics YOLO exported to ONNX | Export formats include ONNX, but browser support would still need a runtime and deployment testing. | No target-device performance evidence exists for PalmStrike. | Can be trained for sword classes with a custom dataset. | Exclude from production selection until licensing is resolved. Ultralytics states its models and code use AGPL-3.0 by default and require an Enterprise License for proprietary/commercial use. |

## Evidence and limits

- MediaPipe’s Object Detector API supports browser inference and EfficientDet-Lite0. Its example loads a model asset and runs detections against images or video. [MediaPipe Tasks Vision Web examples](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/web/vision/README.md)
- EfficientDet-Lite0 uses 320×320 input and is trained on COCO. [Google AI Edge Object Detector model documentation](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector)
- The COCO label map includes baseball bat and knife but no sword. [EfficientDet-Lite0 label map](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0/blob/main/labelmap.txt)
- The 4.4 MB size and 37 ms figure are for the quantized Lite0 model and Pixel 4 CPU with four threads. They are reference values, not results on PalmStrike-supported devices. [TensorFlow Lite Model Maker object detection](https://developers.google.com/edge/litert/libraries/modify/object_detection)
- Google reports that RF-DETR Nano is not yet supported by its Web Object Detector implementation. [MediaPipe Object Detector model documentation](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector)
- ONNX Runtime Web documents WebGPU execution support in Chrome and Edge and a WASM option for lightweight models. [ONNX Runtime Web performance and execution providers](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html)
- Ultralytics documents AGPL-3.0 and Enterprise license paths for code and trained models. [Ultralytics license](https://www.ultralytics.com/license)

The cited model latency, COCO accuracy and class labels do not establish sword detection accuracy, orientation estimation, markerless weapon identity, or the 60 FPS target. No markerless model was added and no accuracy claim is made.

## Browser inference boundary

`src/input/weaponInference.ts` defines a model-agnostic, lazy browser inference boundary for the two registered sword classes. `src/input/mediaPipeWeaponProvider.ts` supplies an opt-in MediaPipe Tasks Vision Object Detector adapter for a future custom model. It expects model metadata labels `chevalier_sword` and `soulsucker_sword`, processes monotonically timestamped video frames, maps pixel boxes to normalized coordinates, uses GPU with CPU initialization fallback, and closes the detector on disposal. Both model and WASM paths must resolve to same-origin assets. The boundary validates boxes, class IDs and finite confidence; applies a configurable confidence floor and bounded detection count; serializes frames; reports inference latency; and falls back to existing printed-marker observations on load errors, timeouts, invalid output, inference errors or disposal. Late model loads are disposed and session cancellation does not wait for a model timeout.

Returned markerless detections are explicitly **candidates**, not equipment or combat decisions. No model file is bundled and this provider is not enabled by the game. A future adapter must pass the held-out dataset, licensing, browser compatibility, latency and device evaluation gates below before it may affect local weapon selection; multiplayer equipment remains server-authoritative. MediaPipe's video inference call is synchronous; evaluate worker offload and target-device frame latency before enabling gameplay use.

## Requirements before model integration

1. Collect and label rights-cleared webcam frames containing the supplied sword models and visually similar negatives. Include handed use, orientation, distance, perspective, backgrounds, lighting, motion blur, partial occlusion and empty-hand frames.
2. Separate train, validation and held-out test captures by recording session and physical environment to avoid near-duplicate leakage.
3. Train at least a two-class sword detector or class-plus-instance classifier using a deployment-permitted training stack. Record model and dataset licenses.
4. Measure precision, recall, false positive rate, identity confusion, orientation error and tracking continuity on held-out clips.
5. Measure model bytes, cold-start time, memory, per-frame latency and end-to-end camera-to-render latency on desktop and weaker supported devices, with MediaPipe hand tracking active.
6. Integrate only behind a capability and quality gate. Keep printed markers as fallback and do not let an uncertain model change weapon equipment in authoritative multiplayer.
