// designer.js - Editor Visual de Etiquetas Zebra ZPL interactivo en HTML5 Canvas

// Valores Mock para simulación de variables en el lienzo de diseño
const mockVariables = {
    "SD": "SECTOR LOGÍSTICA / EMBARQUE",
    "codigo_producto": "PRD-99210-AB",
    "fecha_hora": "2026-05-29 17:00",
    "descripcion": "PLANCHAS ACERO 2x1.5M 1/8",
    "qr": "https://empresa.com/tracking/PRD-99210-AB"
};
window.mockVariables = mockVariables;

class ZebraLabelDesigner {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        
        this.template = {
            name: "Etiqueta Estándar Zebra",
            width: 800,
            height: 600,
            elements: []
        };
        
        this.selectedElementId = null;
        this.isDragging = false;
        this.dragMode = null; // 'move' o 'resize'
        this.dragStartX = 0;
        this.dragStartY = 0;
        this.elementStartX = 0;
        this.elementStartY = 0;
        this.elementStartW = 0;
        this.elementStartH = 0;
        this.elementStartSize = 0;
        
        this.resizeHandleSize = 8;
        this.zoom = 2.0;
        
        // Configurar escuchas de eventos de mouse en el canvas
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
        
        // Listener de teclado para suprimir (Delete)
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Delete' && this.selectedElementId) {
                // Verificar que no se esté editando un input
                if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
                    this.deleteSelectedElement();
                }
            }
        });
        
        this.onTemplateChangeCallback = null;
    }
    
    // Registrar callback para notificar cambios en la plantilla
    onTemplateChange(callback) {
        this.onTemplateChangeCallback = callback;
    }
    
    triggerChange() {
        if (this.onTemplateChangeCallback) {
            this.onTemplateChangeCallback(this.template);
        }
        this.draw();
    }
    
    setTemplate(template) {
        this.template = JSON.parse(JSON.stringify(template));
        this.selectedElementId = null;
        this.adjustCanvasSize();
        this.triggerChange();
    }
    
    adjustCanvasSize() {
        this.canvas.width = this.template.width || 800;
        this.canvas.height = this.template.height || 600;
        this.updateCanvasStyleSize();
    }
    
    updateCanvasStyleSize() {
        const zoom = this.zoom || 1;
        this.canvas.style.width = (this.canvas.width * zoom) + 'px';
        this.canvas.style.height = (this.canvas.height * zoom) + 'px';
    }
    
    // Obtener coordenadas locales del mouse en el Canvas
    getMouseCoords(e) {
        const rect = this.canvas.getBoundingClientRect();
        // Escalar de acuerdo al tamaño lógico del canvas
        const x = (e.clientX - rect.left) * (this.canvas.width / rect.width);
        const y = (e.clientY - rect.top) * (this.canvas.height / rect.height);
        return { x: Math.round(x), y: Math.round(y) };
    }
    
    // Reemplaza variables en un texto para la simulación visual
    interpolateText(text) {
        if (!text) return "";
        let result = text;
        const vars = window.mockVariables || mockVariables;
        for (const [key, value] of Object.entries(vars)) {
            result = result.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g'), value);
        }
        return result;
    }
    
    // Agregar un nuevo elemento a la plantilla
    addElement(type) {
        const id = "el_" + Date.now();
        const centerX = Math.round((this.template.width || 800) / 2);
        const centerY = Math.round((this.template.height || 600) / 2);
        
        let newEl = {
            id: id,
            type: type,
            x: centerX,
            y: centerY,
            rotation: 0
        };
        
        switch (type) {
            case 'text':
                newEl.content = "Texto de ejemplo";
                newEl.fontSize = 24;
                newEl.bold = false;
                newEl.x = Math.round(centerX - 80);
                newEl.y = Math.round(centerY + 12);
                break;
            case 'barcode':
                newEl.content = "{{codigo_producto}}";
                newEl.height = 70;
                newEl.width = 2; // narrow bar width
                newEl.x = Math.round(centerX - 100);
                newEl.y = Math.round(centerY - 35);
                break;
            case 'qr':
                newEl.content = "{{qr}}";
                newEl.size = 5; // QR magnification factor
                newEl.x = Math.round(centerX - 55);
                newEl.y = Math.round(centerY - 55);
                break;
            case 'rectangle':
                newEl.w = 200;
                newEl.h = 100;
                newEl.border = 3;
                newEl.x = Math.round(centerX - 100);
                newEl.y = Math.round(centerY - 50);
                break;
            case 'line':
                newEl.w = 300;
                newEl.h = 0;
                newEl.border = 2;
                newEl.x = Math.round(centerX - 150);
                newEl.y = centerY;
                break;
        }
        
        this.template.elements.push(newEl);
        this.selectedElementId = id;
        this.triggerChange();
        this.populateProperties(newEl);
    }
    
    deleteSelectedElement() {
        if (!this.selectedElementId) return;
        this.template.elements = this.template.elements.filter(el => el.id !== this.selectedElementId);
        this.selectedElementId = null;
        this.triggerChange();
        this.populateProperties(null);
    }
    
    // Obtener caja de límites del elemento para hit-testing
    getElementBounds(el) {
        const x = el.x;
        const y = el.y;
        
        switch (el.type) {
            case 'text':
                const fontSize = el.fontSize || 20;
                const displayText = this.interpolateText(el.content);
                // Ancho estimado: aprox 0.55 de fontSize por carácter
                const estWidth = Math.max(20, displayText.length * fontSize * 0.55);
                const estHeight = fontSize;
                
                // Rotaciones
                if (el.rotation === 90) return { x: x - estHeight, y: y, w: estHeight, h: estWidth };
                if (el.rotation === 180) return { x: x - estWidth, y: y - estHeight, w: estWidth, h: estHeight };
                if (el.rotation === 270) return { x: x, y: y - estWidth, w: estHeight, h: estWidth };
                return { x: x, y: y, w: estWidth, h: estHeight }; // Normal baseline top para canvas (alineado con ZPL)
                
            case 'barcode':
                const bContent = this.interpolateText(el.content);
                const bWidth = el.width || 2;
                const bHeight = el.height || 60;
                // Code 128 estimación de tamaño de barras
                const estBWidth = Math.max(60, bContent.length * bWidth * 11 + 35);
                
                if (el.rotation === 90) return { x: x - bHeight, y: y, w: bHeight, h: estBWidth };
                if (el.rotation === 180) return { x: x - estBWidth, y: y - bHeight, w: estBWidth, h: bHeight };
                if (el.rotation === 270) return { x: x, y: y - estBWidth, w: bHeight, h: estBWidth };
                return { x: x, y: y, w: estBWidth, h: bHeight };
                
            case 'qr':
                const qSize = el.size || 5;
                const qrDim = qSize * 22; // Escala visual aproximada
                
                if (el.rotation === 90) return { x: x - qrDim, y: y, w: qrDim, h: qrDim };
                if (el.rotation === 180) return { x: x - qrDim, y: y - qrDim, w: qrDim, h: qrDim };
                if (el.rotation === 270) return { x: x, y: y - qrDim, w: qrDim, h: qrDim };
                return { x: x, y: y, w: qrDim, h: qrDim };
                
            case 'rectangle':
                return { x: x, y: y, w: el.w, h: el.h };
                
            case 'line':
                const border = el.border || 2;
                const lw = el.w || 2;
                const lh = el.h || 0;
                // Si la línea tiene altura cero (horizontal), le damos un área interactiva mínima para fácil selección
                const boxW = Math.max(lw, 10);
                const boxH = lh === 0 ? Math.max(border * 2, 10) : lh;
                return { x: x, y: y - (lh === 0 ? boxH / 2 : 0), w: boxW, h: boxH };
        }
        return { x: x, y: y, w: 20, h: 20 };
    }
    
    // Obtener las coordenadas del tirador de redimensionamiento (esquina inferior derecha)
    getResizeHandleCoords(el) {
        const bounds = this.getElementBounds(el);
        // El tirador se sitúa en la esquina inferior derecha
        return {
            x: bounds.x + bounds.w,
            y: bounds.y + bounds.h
        };
    }
    
    // Verificar si el click da en el tirador de redimensionamiento
    isOverResizeHandle(el, mouseX, mouseY) {
        // Solo elementos redimensionables o escalables
        if (['text', 'barcode', 'qr', 'rectangle', 'line'].indexOf(el.type) === -1) return false;
        
        const handle = this.getResizeHandleCoords(el);
        const distance = Math.sqrt(Math.pow(mouseX - handle.x, 2) + Math.pow(mouseY - handle.y, 2));
        return distance <= this.resizeHandleSize + 4;
    }
    
    // Manejo de Eventos MouseDown
    handleMouseDown(e) {
        const coords = this.getMouseCoords(e);
        const mouseX = coords.x;
        const mouseY = coords.y;
        
        // 1. Si hay un elemento seleccionado, verificar si dio click en su tirador de redimensionar
        if (this.selectedElementId) {
            const el = this.template.elements.find(item => item.id === this.selectedElementId);
            if (el && this.isOverResizeHandle(el, mouseX, mouseY)) {
                this.isDragging = true;
                this.dragMode = 'resize';
                this.dragStartX = mouseX;
                this.dragStartY = mouseY;
                this.elementStartX = el.x;
                this.elementStartY = el.y;
                this.elementStartW = el.w || 0;
                this.elementStartH = el.h || 0;
                this.elementStartSize = el.size || el.fontSize || 0;
                return;
            }
        }
        
        // 2. Si no, hacer Hit-Testing para seleccionar un elemento (de atrás hacia adelante, los más nuevos arriba)
        let found = null;
        for (let i = this.template.elements.length - 1; i >= 0; i--) {
            const el = this.template.elements[i];
            const bounds = this.getElementBounds(el);
            
            if (mouseX >= bounds.x && mouseX <= bounds.x + bounds.w &&
                mouseY >= bounds.y && mouseY <= bounds.y + bounds.h) {
                found = el;
                break;
            }
        }
        
        if (found) {
            this.selectedElementId = found.id;
            this.isDragging = true;
            this.dragMode = 'move';
            this.dragStartX = mouseX;
            this.dragStartY = mouseY;
            this.elementStartX = found.x;
            this.elementStartY = found.y;
            
            this.populateProperties(found);
        } else {
            this.selectedElementId = null;
            this.populateProperties(null);
        }
        
        this.draw();
    }
    
    // Manejo de Eventos MouseMove
    handleMouseMove(e) {
        const coords = this.getMouseCoords(e);
        const mouseX = coords.x;
        const mouseY = coords.y;
        
        // Cambiar el cursor del mouse si se posa sobre un tirador o un elemento
        if (!this.isDragging) {
            let cursor = 'default';
            
            if (this.selectedElementId) {
                const el = this.template.elements.find(item => item.id === this.selectedElementId);
                if (el && this.isOverResizeHandle(el, mouseX, mouseY)) {
                    cursor = 'se-resize';
                    this.canvas.style.cursor = cursor;
                    return;
                }
            }
            
            // Comprobar si está sobre cualquier elemento para mostrar la mano de mover
            for (let i = this.template.elements.length - 1; i >= 0; i--) {
                const el = this.template.elements[i];
                const bounds = this.getElementBounds(el);
                if (mouseX >= bounds.x && mouseX <= bounds.x + bounds.w &&
                    mouseY >= bounds.y && mouseY <= bounds.y + bounds.h) {
                    cursor = 'move';
                    break;
                }
            }
            this.canvas.style.cursor = cursor;
            return;
        }
        
        // Si está arrastrando/moviendo o redimensionando
        const el = this.template.elements.find(item => item.id === this.selectedElementId);
        if (!el) return;
        
        const dx = mouseX - this.dragStartX;
        const dy = mouseY - this.dragStartY;
        
        if (this.dragMode === 'move') {
            el.x = this.elementStartX + dx;
            el.y = this.elementStartY + dy;
            
            // Limitar dentro de los bordes lógicos de la etiqueta con un margen
            el.x = Math.max(-50, Math.min(this.canvas.width + 50, el.x));
            el.y = Math.max(-50, Math.min(this.canvas.height + 50, el.y));
            
            // Actualizar inputs en el panel de propiedades en tiempo real
            document.getElementById('prop-x').value = el.x;
            document.getElementById('prop-y').value = el.y;
        } 
        else if (this.dragMode === 'resize') {
            if (el.type === 'rectangle') {
                el.w = Math.max(10, this.elementStartW + dx);
                el.h = Math.max(10, this.elementStartH + dy);
                document.getElementById('prop-w').value = el.w;
                document.getElementById('prop-h').value = el.h;
            } 
            else if (el.type === 'line') {
                el.w = Math.max(10, this.elementStartW + dx);
                // Si es vertical u horizontal, redimensionar
                if (el.h > 0) {
                    el.h = Math.max(10, this.elementStartH + dy);
                    document.getElementById('prop-h').value = el.h;
                }
                document.getElementById('prop-w').value = el.w;
            }
            else if (el.type === 'text') {
                // Escalar fontSize de acuerdo a la dirección diagonal del arrastre
                const scale = Math.max(8, this.elementStartSize + Math.round((dx + dy) / 2));
                el.fontSize = Math.min(150, scale);
                document.getElementById('prop-size').value = el.fontSize;
            }
            else if (el.type === 'qr') {
                const scale = Math.max(1, this.elementStartSize + Math.round((dx + dy) / 20));
                el.size = Math.min(10, scale);
                document.getElementById('prop-size').value = el.size;
            }
            else if (el.type === 'barcode') {
                // Escalar altura del código de barras
                el.height = Math.max(10, this.elementStartH + dy);
                // Escalar grosor del código de barras (width de 1 a 10)
                const thickness = Math.max(1, this.elementStartSize + Math.round(dx / 30));
                el.width = Math.min(10, thickness);
                
                document.getElementById('prop-h').value = el.height;
                document.getElementById('prop-size').value = el.width;
            }
        }
        
        this.triggerChange();
    }
    
    // Manejo de Eventos MouseUp
    handleMouseUp() {
        if (this.isDragging) {
            this.isDragging = false;
            this.dragMode = null;
            this.triggerChange();
        }
    }
    
    // Pintar el Lienzo en Pantalla
    draw() {
        // Limpiar lienzo
        this.ctx.fillStyle = '#e2e8f0';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Dibujar el fondo "blanco" de la etiqueta física
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Dibujar rejilla técnica sutil de puntos sobre el papel
        this.ctx.fillStyle = '#e2e8f0';
        const gridGap = 20;
        for (let x = gridGap; x < this.canvas.width; x += gridGap) {
            for (let y = gridGap; y < this.canvas.height; y += gridGap) {
                this.ctx.fillRect(x, y, 1.5, 1.5);
            }
        }
        
        // Dibujar los elementos individuales
        this.template.elements.forEach(el => {
            this.drawElement(el);
        });
        
        // Dibujar bordes de selección y tiradores si hay un elemento activo
        if (this.selectedElementId) {
            const el = this.template.elements.find(item => item.id === this.selectedElementId);
            if (el) {
                const bounds = this.getElementBounds(el);
                
                // Línea de selección Neón
                this.ctx.strokeStyle = '#00f2fe';
                this.ctx.lineWidth = 1.5;
                this.ctx.strokeRect(bounds.x - 2, bounds.y - 2, bounds.w + 4, bounds.h + 4);
                
                // Sombra Neón sutil
                this.ctx.shadowColor = 'rgba(0, 242, 254, 0.4)';
                this.ctx.shadowBlur = 6;
                
                // Dibujar el tirador de redimensionamiento en la esquina inferior derecha
                const handle = this.getResizeHandleCoords(el);
                this.ctx.fillStyle = '#00f2fe';
                this.ctx.strokeStyle = '#ffffff';
                this.ctx.lineWidth = 1.5;
                this.ctx.fillRect(handle.x - this.resizeHandleSize/2, handle.y - this.resizeHandleSize/2, this.resizeHandleSize, this.resizeHandleSize);
                this.ctx.strokeRect(handle.x - this.resizeHandleSize/2, handle.y - this.resizeHandleSize/2, this.resizeHandleSize, this.resizeHandleSize);
                
                // Resetear efectos de sombra
                this.ctx.shadowBlur = 0;
            }
        }
    }
    
    // Renderizado de un Elemento Individual sobre el Canvas
    drawElement(el) {
        this.ctx.save();
        
        const x = el.x;
        const y = el.y;
        
        // Aplicar rotaciones
        this.ctx.translate(x, y);
        if (el.rotation) {
            this.ctx.rotate((el.rotation * Math.PI) / 180);
        }
        
        this.ctx.fillStyle = '#000000';
        this.ctx.strokeStyle = '#000000';
        
        switch (el.type) {
            case 'text':
                const fontSize = el.fontSize || 20;
                const txt = this.interpolateText(el.content);
                
                this.ctx.textBaseline = 'top';
                this.ctx.font = `${el.bold ? 'bold' : 'normal'} ${fontSize}px 'Outfit', sans-serif`;
                
                // Dibujar el texto simulado (alineado con ZPL en 0, 0)
                this.ctx.fillText(txt, 0, 0);
                break;
                
            case 'barcode':
                const bContent = this.interpolateText(el.content);
                const bWidth = el.width || 2;
                const bHeight = el.height || 60;
                
                // Dibujar un código de barras simulado (secuencia de líneas gruesas/finas)
                this.ctx.lineWidth = 1;
                // Generar barras consistentes pero con aspecto realista basadas en la cadena
                let hash = 0;
                for (let k = 0; k < bContent.length; k++) {
                    hash += bContent.charCodeAt(k);
                }
                
                let curX = 0;
                this.ctx.fillStyle = '#000000';
                for (let i = 0; i < 28 + (bContent.length * 2.5); i++) {
                    const barThickness = ((i + hash) % 3 === 0) ? bWidth * 2 : bWidth;
                    const spaceThickness = ((i + hash) % 4 === 0) ? bWidth * 1.8 : bWidth * 0.8;
                    
                    this.ctx.fillRect(curX, 0, barThickness, bHeight - 12);
                    curX += barThickness + spaceThickness;
                }
                
                // Texto abajo del código
                this.ctx.font = `11px 'JetBrains Mono', monospace`;
                this.ctx.textAlign = 'center';
                this.ctx.fillText(bContent, curX / 2, bHeight - 10);
                break;
                
            case 'qr':
                const qContent = this.interpolateText(el.content);
                const qSize = el.size || 5;
                const qrDim = qSize * 22;
                
                // Dibujar mockup de código QR de alta fidelidad visual
                // Cuadro exterior
                this.ctx.lineWidth = 1;
                this.ctx.strokeRect(0, 0, qrDim, qrDim);
                
                // Dibujar las tres marcas de esquina del QR (Finder patterns)
                const patternSize = Math.max(12, qrDim * 0.25);
                
                // Esquina sup-izq
                this.ctx.fillRect(0, 0, patternSize, patternSize);
                this.ctx.fillStyle = '#ffffff';
                this.ctx.fillRect(2, 2, patternSize - 4, patternSize - 4);
                this.ctx.fillStyle = '#000000';
                this.ctx.fillRect(4, 4, patternSize - 8, patternSize - 8);
                
                // Esquina sup-der
                this.ctx.fillRect(qrDim - patternSize, 0, patternSize, patternSize);
                this.ctx.fillStyle = '#ffffff';
                this.ctx.fillRect(qrDim - patternSize + 2, 2, patternSize - 4, patternSize - 4);
                this.ctx.fillStyle = '#000000';
                this.ctx.fillRect(qrDim - patternSize + 4, 4, patternSize - 8, patternSize - 8);
                
                // Esquina inf-izq
                this.ctx.fillRect(0, qrDim - patternSize, patternSize, patternSize);
                this.ctx.fillStyle = '#ffffff';
                this.ctx.fillRect(2, qrDim - patternSize + 2, patternSize - 4, patternSize - 4);
                this.ctx.fillStyle = '#000000';
                this.ctx.fillRect(4, qrDim - patternSize + 4, patternSize - 8, patternSize - 8);
                
                // Llenar el resto del QR con píxeles pixelados deterministas
                let qrHash = 17;
                for (let k = 0; k < qContent.length; k++) {
                    qrHash = (qrHash * 31) + qContent.charCodeAt(k);
                }
                
                const pixelSize = Math.max(2, qSize * 1.5);
                this.ctx.fillStyle = '#000000';
                for (let px = 0; px < qrDim; px += pixelSize) {
                    for (let py = 0; py < qrDim; py += pixelSize) {
                        // Evitar pisar las esquinas de control Finder
                        const insideTopLeft = (px < patternSize && py < patternSize);
                        const insideTopRight = (px > qrDim - patternSize && py < patternSize);
                        const insideBottomLeft = (px < patternSize && py > qrDim - patternSize);
                        
                        if (!insideTopLeft && !insideTopRight && !insideBottomLeft) {
                            // Pseudo-aleatorio determinista basado en hash
                            const noiseVal = Math.sin(px * 12.9898 + py * 78.233 + qrHash) * 43758.5453;
                            if ((noiseVal - Math.floor(noiseVal)) > 0.52) {
                                this.ctx.fillRect(px, py, pixelSize, pixelSize);
                            }
                        }
                    }
                }
                break;
                
            case 'rectangle':
                const border = el.border || 1;
                this.ctx.lineWidth = border;
                // Dibujar caja vacía con el grosor del borde
                this.ctx.strokeRect(0, 0, el.w, el.h);
                break;
                
            case 'line':
                const lBorder = el.border || 2;
                this.ctx.lineWidth = lBorder;
                this.ctx.beginPath();
                this.ctx.moveTo(0, 0);
                this.ctx.lineTo(el.w, el.h);
                this.ctx.stroke();
                break;
        }
        
        this.ctx.restore();
    }
    
    // Cargar los campos de propiedades en el panel derecho lateral
    populateProperties(el) {
        const panel = document.getElementById('properties-panel');
        const emptyState = document.getElementById('properties-empty');
        const form = document.getElementById('properties-form');
        
        if (!el) {
            emptyState.style.display = 'block';
            form.style.display = 'none';
            return;
        }
        
        emptyState.style.display = 'none';
        form.style.display = 'block';
        
        document.getElementById('prop-id').value = el.id;
        document.getElementById('prop-type').value = el.type.toUpperCase();
        document.getElementById('prop-x').value = el.x;
        document.getElementById('prop-y').value = el.y;
        document.getElementById('prop-rotation').value = el.rotation || 0;
        
        // Controlar visibilidad de campos especializados según el tipo de elemento
        const rowContent = document.getElementById('row-prop-content');
        const rowDimensions = document.getElementById('row-prop-dimensions');
        const rowSize = document.getElementById('row-prop-size');
        const rowBold = document.getElementById('row-prop-bold');
        
        const lblW = document.getElementById('lbl-prop-w');
        const colW = document.getElementById('col-prop-w');
        const colH = document.getElementById('col-prop-h');
        
        const lblSize = document.getElementById('lbl-prop-size');
        const inputSize = document.getElementById('prop-size');
        
        // Reset defaults
        rowContent.style.display = 'none';
        rowDimensions.style.display = 'none';
        rowSize.style.display = 'none';
        rowBold.style.display = 'none';
        
        if (el.type === 'text') {
            rowContent.style.display = 'block';
            document.getElementById('prop-content').value = el.content || "";
            
            rowSize.style.display = 'block';
            lblSize.innerText = "Tamaño Letra (dots)";
            inputSize.value = el.fontSize || 20;
            inputSize.min = 8;
            inputSize.max = 120;
            
            rowBold.style.display = 'block';
            document.getElementById('prop-bold').checked = el.bold || false;
        }
        else if (el.type === 'barcode') {
            rowContent.style.display = 'block';
            document.getElementById('prop-content').value = el.content || "";
            
            rowDimensions.style.display = 'grid';
            colW.style.display = 'none'; // El ancho se controla con el grosor de barra (size)
            colH.style.display = 'block';
            document.getElementById('prop-h').value = el.height || 60;
            
            rowSize.style.display = 'block';
            lblSize.innerText = "Grosor Barra (1-10)";
            inputSize.value = el.width || 2;
            inputSize.min = 1;
            inputSize.max = 10;
        }
        else if (el.type === 'qr') {
            rowContent.style.display = 'block';
            document.getElementById('prop-content').value = el.content || "";
            
            rowSize.style.display = 'block';
            lblSize.innerText = "Escala QR (1-10)";
            inputSize.value = el.size || 5;
            inputSize.min = 1;
            inputSize.max = 10;
        }
        else if (el.type === 'rectangle') {
            rowDimensions.style.display = 'grid';
            colW.style.display = 'block';
            colH.style.display = 'block';
            lblW.innerText = "Ancho (dots)";
            document.getElementById('prop-w').value = el.w || 100;
            document.getElementById('prop-h').value = el.h || 100;
            
            rowSize.style.display = 'block';
            lblSize.innerText = "Espesor Borde";
            inputSize.value = el.border || 2;
            inputSize.min = 1;
            inputSize.max = 30;
        }
        else if (el.type === 'line') {
            rowDimensions.style.display = 'grid';
            colW.style.display = 'block';
            colH.style.display = 'block';
            lblW.innerText = "Largo (dots)";
            document.getElementById('prop-w').value = el.w || 100;
            document.getElementById('prop-h').value = el.h || 0; // Si es 0 es horizontal
            
            rowSize.style.display = 'block';
            lblSize.innerText = "Grosor Línea";
            inputSize.value = el.border || 2;
            inputSize.min = 1;
            inputSize.max = 30;
        }
    }
    
    // Guardar cambios aplicados manualmente desde el formulario del sidebar derecho
    applySidebarChanges() {
        if (!this.selectedElementId) return;
        const el = this.template.elements.find(item => item.id === this.selectedElementId);
        if (!el) return;
        
        el.x = parseInt(document.getElementById('prop-x').value) || 0;
        el.y = parseInt(document.getElementById('prop-y').value) || 0;
        el.rotation = parseInt(document.getElementById('prop-rotation').value) || 0;
        
        if (el.type === 'text') {
            el.content = document.getElementById('prop-content').value;
            el.fontSize = parseInt(document.getElementById('prop-size').value) || 20;
            el.bold = document.getElementById('prop-bold').checked;
        }
        else if (el.type === 'barcode') {
            el.content = document.getElementById('prop-content').value;
            el.height = parseInt(document.getElementById('prop-h').value) || 60;
            el.width = parseInt(document.getElementById('prop-size').value) || 2;
        }
        else if (el.type === 'qr') {
            el.content = document.getElementById('prop-content').value;
            el.size = parseInt(document.getElementById('prop-size').value) || 5;
        }
        else if (el.type === 'rectangle') {
            el.w = parseInt(document.getElementById('prop-w').value) || 100;
            el.h = parseInt(document.getElementById('prop-h').value) || 100;
            el.border = parseInt(document.getElementById('prop-size').value) || 2;
        }
        else if (el.type === 'line') {
            el.w = parseInt(document.getElementById('prop-w').value) || 100;
            el.h = parseInt(document.getElementById('prop-h').value) || 0;
            el.border = parseInt(document.getElementById('prop-size').value) || 2;
        }
        
        this.triggerChange();
    }
}
