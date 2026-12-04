export const phones = [
  ['iphone18pro','iPhone 18 Pro',325,688,30,19],
  ['iphone18promax','iPhone 18 Pro Max',355,748,32,20],
  ['iphoneair','iPhone Air',332,707,32,12],
  ['iphone17','iPhone 17',319,680,29,17],
  ['iphone17pro','iPhone 17 Pro',326,689,30,20],
  ['iphone17promax','iPhone 17 Pro Max',355,748,32,20],
  ['iphone17e','iPhone 17e',311,665,28,17],
  ['iphoneduo','iPhone Duo',590,645,26,13],
].map(([id,name,width,height,radius,depth]) => ({id,name,width,height,radius,depth,foldable:id==='iphoneduo'}));
