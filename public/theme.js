try{const p=JSON.parse(localStorage.getItem('edumax-theme')||'{}');document.documentElement.dataset.theme=p.theme||0;document.documentElement.dataset.dark=p.dark?1:0}catch{}
