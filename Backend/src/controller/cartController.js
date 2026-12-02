import Cart from '../models/cartModel.js';
import { changeCart } from '../services/cartService.js';
import Order from '../models/oderModel.js';

// 1. LẤY CHI TIẾT GIỎ HÀNG 
export const getCart = async (req, res) => {
  try {
    const userId = req.user.id; 

    let cart = await Cart.findOne({ user_id: userId }).populate({
      path: 'items.product_id',
      select: 'name price imageUrl stock' 
    });

    // Nếu user chưa từng có giỏ hàng, hoặc giỏ hàng trống
    if (!cart || cart.items.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'Giỏ hàng trống',
        data: { 
            items: [],
            subTotal: 0,           // Tạm tính
            discountAmount: 0,     // Tiền giảm
            finalPrice: 0,         // Tổng thanh toán
            discountMessages: []   // Lời nhắn
        }
      });
    }

    // --- BẮT ĐẦU TÍNH TỔNG TIỀN ---
    let subTotal = 0; // Đổi tên thành subTotal cho chuẩn "Tạm tính"

    // Remove only the missing rows; never save a stale copy over concurrent additions.
    const validItems = cart.items.filter(item => item.product_id !== null);

    validItems.forEach(item => {
      subTotal += item.product_id.price * item.quantity;
    });

    const missingIds = cart.items.filter(item => item.product_id === null).map(item => item._id);
    if (missingIds.length) {
      await Cart.updateOne({ _id: cart._id }, { $pull: { items: { _id: { $in: missingIds } } }, $inc: { __v: 1 } });
    }

    // --- KẾT THÚC TÍNH TỔNG TIỀN ---

    // ==========================================
    // 🚀 LOGIC KIỂM TRA & ÁP DỤNG GIẢM GIÁ 15% KHÁCH MỚI
    // ==========================================
    let discountAmount = 0;
    let discountMessages = [];

    // Tìm xem khách đã có đơn hàng nào thành công chưa
    const existingOrder = await Order.findOne({ 
      userId: userId, 
      status: { $ne: 'cancelled' } 
    });

    // Nếu chưa có đơn nào VÀ giỏ hàng có tiền
    if (!existingOrder && subTotal > 0) {
      discountAmount = Math.round(subTotal * 0.15); // Tính 15%
      discountMessages.push("Giảm 15% ưu đãi đơn hàng đầu tiên");
    }

    // Chốt lại giá cuối
    let finalPrice = subTotal - discountAmount;
    if (finalPrice < 0) finalPrice = 0;

    return res.status(200).json({
      success: true,
      data: {
        _id: cart._id,
        user_id: cart.user_id,
        items: validItems,
        subTotal: subTotal,             // Tạm tính (giá gốc)
        discountAmount: discountAmount, // Số tiền được hệ thống tự giảm
        finalPrice: finalPrice,         // Tổng tiền cuối cùng phải trả
        discountMessages: discountMessages // Gửi mảng câu chữ về cho Frontend in ra
      }
    });

  } catch (error) {
    return res.status(500).json({ success: false, message: 'Lỗi server', error: error.message });
  }
};

const cartError = (res, error) => {
  const conflict = error.name === 'VersionError';
  return res.status(conflict ? 409 : error.status || 500).json({
    success: false,
    message: conflict ? 'Giỏ hàng vừa thay đổi. Vui lòng tải lại và thử lại.' : error.status ? error.message : 'Không thể cập nhật giỏ hàng. Vui lòng thử lại.'
  });
};

export const addToCart = async (req, res) => {
  try {
    const { cart, created } = await changeCart(req.user.id, req.body?.product_id, req.body?.quantity, 'add');
    return res.status(created ? 201 : 200).json({ success: true, message: 'Đã thêm vào giỏ hàng!', data: cart });
  } catch (error) { return cartError(res, error); }
};

export const updateCartItem = async (req, res) => {
  try {
    const { cart } = await changeCart(req.user.id, req.params.id, req.body?.quantity, 'update');
    return res.status(200).json({ success: true, message: 'Đã cập nhật số lượng!', data: cart });
  } catch (error) { return cartError(res, error); }
};

export const removeFromCart = async (req, res) => {
  try {
    const { cart } = await changeCart(req.user.id, req.params.id, undefined, 'remove');
    return res.status(200).json({ success: true, message: 'Đã xóa sản phẩm khỏi giỏ!', data: cart });
  } catch (error) { return cartError(res, error); }
};
