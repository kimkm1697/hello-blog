import { showImage } from './draft-cloud.js';
import { localImage } from './format';

const $ = id => document.getElementById(id);
const width = 1200, height = 630;

async function prepare(file) {
  if (!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type) || file.size > 16*1024*1024)
    throw new Error('16MB 이하 JPG, PNG, WebP, AVIF 이미지를 선택하세요.');
  const source = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const scale = Math.max(width/source.width, height/source.height);
  context.fillStyle = '#fff';
  context.fillRect(0,0,width,height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, (width-source.width*scale)/2, (height-source.height*scale)/2, source.width*scale, source.height*scale);
  source.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.91));
  if (!blob || blob.size > 5000000) throw new Error('대표 이미지를 변환할 수 없습니다.');
  return {blob, small:scale>1};
}

export function thumbnail(base, onChange, lock, upload) {
  let path = '', pending, preview, small, active;
  const uploaded = new Map();
  const fallback = base + '/images/hello-blog.jpg';
  function resetPending() {
    if (preview) URL.revokeObjectURL(preview);
    pending = preview = small = null;
  }
  function show() {
    $('cover-shortcut').querySelector('span').textContent=path||pending?'대표 이미지 변경':'대표 이미지';
    showImage($('thumbnail-preview'),preview || uploaded.get(path) || path || fallback);
    $('thumbnail-upload').hidden = !pending;
    $('thumbnail-clear').hidden = $('alt-field').hidden = !pending && !path;
    $('thumbnail-clear').textContent = pending ? '선택 취소' : '대표 이미지 해제';
    $('thumbnail-info').textContent = pending ?
      (small ? '작은 이미지를 확대했습니다. ' : '') + '‘비공개로 첨부’를 누르면 다른 기기에도 반영됩니다.' :
      path ? '등록된 대표 이미지' : '미등록 시 공유 카드에 기본 이미지를 사용합니다.';
  }
  $('thumbnail-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    lock(true);
    try {
      const result = await prepare(file);
      resetPending();
      pending = result.blob;
      small = result.small;
      preview = URL.createObjectURL(pending);
      $('preview-box').open = true;
      show();
    } catch (err) { $('thumbnail-info').textContent = err.message || '이미지를 읽지 못했습니다.'; }
    finally {lock(false);}
  };
  $('thumbnail-clear').onclick = () => {
    if (pending) resetPending();
    else {path = ''; $('thumbnail-alt').value = ''; onChange();}
    show();
  };
  $('thumbnail-upload').onclick = () => upload(pending,'thumbnail');
  return {
    get pending() {return !!pending;},
    // Keep an unuploaded JPEG on this device during the GitHub round trip only.
    async snapshot() {
      if(!pending)return;
      const reader=new FileReader();
      const image=await new Promise((resolve,reject)=>{
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error('대표 이미지를 임시 저장할 수 없습니다.'));
        reader.readAsDataURL(pending);
      });
      return {image,small,alt:$('thumbnail-alt').value};
    },
    restore(snapshot) {
      if(!snapshot?.image?.startsWith('data:image/jpeg;base64,'))return;
      const bytes=Uint8Array.from(atob(snapshot.image.split(',')[1]),c=>c.charCodeAt(0));
      pending=new Blob([bytes],{type:'image/jpeg'});
      small=snapshot.small;
      preview=URL.createObjectURL(pending);
      $('thumbnail-alt').value=snapshot.alt;
      $('preview-box').open=true;
      show();
    },
    preview() {return active ? preview || uploaded.get(path) || path : '';},
    open(meta) {
      resetPending();
      active = meta.kind !== 'reading-log';
      $('thumbnail-fields').hidden = !active;
      path = localImage(meta.thumbnail) ? meta.thumbnail : '';
      $('thumbnail-alt').value = meta.thumbnailAlt || '';
      $('preview-box').open = false;
      show();
    },
    uploaded(src) {
      path = src;
      uploaded.set(path,preview);
      pending = preview = small = null;
      show();
      onChange();
    },
    collect(meta, publishing=false) {
      if (pending && publishing) throw new Error('선택한 대표 이미지를 먼저 첨부하거나 선택을 취소하세요.');
      delete meta.thumbnail;
      delete meta.thumbnailAlt;
      if (active && path) {
        meta.thumbnail = path;
        meta.thumbnailAlt = $('thumbnail-alt').value.trim();
      }
    }
  };
}
