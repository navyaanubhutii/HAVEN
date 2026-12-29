export async function readPhoto(file: File, rotation: number, signal: AbortSignal) {
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 16000000) {
    bitmap.close();
    throw Error('Image too large');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
  const w = bitmap.width*scale, h = bitmap.height*scale;
  canvas.width = rotation%180 ? h : w;
  canvas.height = rotation%180 ? w : h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.rotate(rotation*Math.PI/180);
  ctx.drawImage(bitmap,-w/2,-h/2,w,h);
  bitmap.close();
  const {createWorker,OEM} = await import('tesseract.js');
  signal.throwIfAborted();
  const base = location.origin+'/ocr';
  const worker = createWorker('eng',OEM.LSTM_ONLY,{
    workerPath:base+'/worker.min.js', corePath:base+'/tesseract-core-lstm.wasm.js',
    langPath:base, workerBlobURL:false, errorHandler:()=>{}
  });
  let timer = 0;
  const timeout = new Promise<never>((_,reject)=>{
    timer = window.setTimeout(()=>reject(Error('OCR timeout')),60000);
    signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
  });
  try {
    const engine = await Promise.race([worker,timeout]);
    const result = await Promise.race([engine.recognize(canvas),timeout]);
    if (!result.data.text.trim()) throw Error('Empty receipt');
    return new File([result.data.text],'receipt.txt',{type:'text/plain'});
  } finally {
    clearTimeout(timer);
    void worker.then(engine=>engine.terminate()).catch(()=>{});
  }
}
