import * as ort from 'onnxruntime-web/wasm'
import { serve } from './work'

serve(ort as never, false)
