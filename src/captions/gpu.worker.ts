import * as ort from 'onnxruntime-web/webgpu'
import { serve } from './work'

serve(ort as never, true)
