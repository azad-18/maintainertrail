const paths = {
  file: "M14 2H5v20h14V7l-5-5v6h5M9 13h6M9 17h4",
  open: "M3 18V5h7l2 3h8v3M3 19l3-8h16l-3 8H3Z",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 15v2",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  plus: "M5 12h14M12 5v14",
  swap: "M3 8h17l-4-4M21 16H4l4 4"
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
